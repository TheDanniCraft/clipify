import "server-only";
import { syncBroadcastArchive } from "../broadcast-archive";
import { syncOwnerClipCache } from "@/app/actions/twitch";
import { dbPool } from "@/db/client";
import { captureUnexpectedError } from "@/app/lib/sentryServer";
import { operationalCount, operationalDuration } from "@/app/lib/operationalHealth";
import { nextCrawlAt } from "./cadence";
import { liveStatusFor, readLiveState } from "./live-signals";
import { claimClipCrawlJob, completeClipCrawlJob, retryClipCrawlJob, renewClipCrawlLease, type CrawlJob } from "./queue";

function setting(name: string, fallback: number, maximum: number) {
	const value = Number(process.env[name]);
	return Number.isFinite(value) && value > 0 ? Math.min(maximum, Math.max(1, Math.floor(value))) : fallback;
}
export const clipCrawlBatchSize = setting("CLIP_CRAWL_BATCH_SIZE", 50, 200);
const concurrency = setting("CLIP_CRAWL_CONCURRENCY", 4, 32);
const requestBudget = setting("CLIP_CRAWL_REQUEST_BUDGET", 5, 50);
/** New creators finish history in a few large slices instead of many small ones. */
const seedRequestBudget = setting("CLIP_CRAWL_SEED_REQUEST_BUDGET", 25, 50);
const SEED_CREATOR_AGE = "7 days";
declare global {
	var __clipCrawlActiveWorkers: number | undefined;
	var __clipCrawlClaimCounter: number | undefined;
	var __clipCrawlDispatcher: ClipCrawlDispatcher | undefined;
}

type CrawlKind = CrawlJob["kind"];
const LAG_SAMPLES = 200;

declare global {
	var __clipCrawlLag: { samples: Record<CrawlKind, number[]>; rateLimited: Record<CrawlKind, number>; budgetPauses: Record<CrawlKind, number> } | undefined;
}

function lagStore() {
	globalThis.__clipCrawlLag ??= { samples: { recent: [], backfill: [] }, rateLimited: { recent: 0, backfill: 0 }, budgetPauses: { recent: 0, backfill: 0 } };
	return globalThis.__clipCrawlLag;
}

/** Claim lag (claim time minus due time) feeds the per-class p50/p95 in instance health. */
function recordClaimLag(job: CrawlJob, now = Date.now()) {
	const due = job.next_run_at ? new Date(job.next_run_at).getTime() : Number.NaN;
	if (!Number.isFinite(due)) return;
	const samples = lagStore().samples[job.kind];
	samples.push(Math.max(0, now - due) / 1000);
	if (samples.length > LAG_SAMPLES) samples.shift();
}

function percentile(sorted: number[], fraction: number) {
	if (sorted.length === 0) return 0;
	return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

/** Process-local crawl health: claim lag percentiles, Twitch 429s and slices paused to spare the rate-limit bucket. */
export function getClipCrawlLagStats() {
	const store = lagStore();
	const byKind = (kind: CrawlKind) => {
		const sorted = [...store.samples[kind]].sort((a, b) => a - b);
		return { samples: sorted.length, lagP50Seconds: percentile(sorted, 0.5), lagP95Seconds: percentile(sorted, 0.95), twitch429: store.rateLimited[kind], rateLimitPauses: store.budgetPauses[kind] };
	};
	return { recent: byKind("recent"), backfill: byKind("backfill") };
}
const DEFAULT_SLOTS: Record<CrawlKind, number> = { recent: 3, backfill: 1 };

/** `CLIP_CRAWL_SLOTS=recent:3,backfill:1`; each slot prefers its home class and borrows the other when idle. */
export function crawlSlots(value = process.env.CLIP_CRAWL_SLOTS): Record<CrawlKind, number> {
	const slots = { ...DEFAULT_SLOTS };
	for (const part of value?.split(",") ?? []) {
		const [kind, count] = part.split(":").map((item) => item.trim());
		const parsed = Number(count);
		if ((kind === "recent" || kind === "backfill") && Number.isInteger(parsed) && parsed >= 0 && parsed <= 32) slots[kind] = parsed;
	}
	if (slots.recent + slots.backfill === 0) slots.recent = 1;
	return slots;
}

type CrawlContext = { seeding: boolean; signedUpAt?: number; lastActiveAt?: number };

function time(value: unknown) {
	if (value === null || value === undefined) return undefined;
	const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value));
	return Number.isFinite(parsed) ? parsed : undefined;
}

/** Signup age and latest overlay activity decide history budget and recent-scan tier. */
async function crawlContext(job: CrawlJob): Promise<CrawlContext> {
	const result = await dbPool.query(
		`SELECT u.created_at AS signed_up_at, u.created_at>now()-$2::interval AS seeding,
 (SELECT max(greatest(o.created_at,coalesce(o.last_used_at,o.created_at))) FROM overlays o WHERE o.owner_id=u.id AND o.status='active') AS last_active_at
 FROM users u WHERE u.id=$1`,
		[job.creator_id, SEED_CREATOR_AGE],
	);
	const row = result.rows[0];
	return { seeding: job.kind === "backfill" && Boolean(row?.seeding), signedUpAt: time(row?.signed_up_at), lastActiveAt: time(row?.last_active_at) };
}

async function nextCrawlTime(job: CrawlJob, context: CrawlContext, result: { backfillComplete?: boolean; recentPending?: boolean; idleStreak?: number }) {
	const now = Date.now();
	const live = job.kind === "recent" ? liveStatusFor(await readLiveState(now), job.creator_id, now) : { state: "unknown" as const };
	return nextCrawlAt({ kind: job.kind, now, backfillComplete: Boolean(result.backfillComplete), recentPending: Boolean(result.recentPending), seeding: context.seeding, live, lastActiveAt: context.lastActiveAt, signedUpAt: context.signedUpAt, idleStreak: result.idleStreak ?? 0 });
}

async function collectBroadcastMetadata(creatorId: string) {
	try {
		const result = await syncBroadcastArchive(creatorId);
		operationalCount("clipify.broadcast_archive.jobs", 1, { status: result.ok ? "completed" : result.code });
	} catch (error) {
		captureUnexpectedError(error, "broadcast-archive", "collect");
	}
}

async function processJob(job: CrawlJob) {
	const started = Date.now();
	recordClaimLag(job, started);
	let leaseLost = false;
	let heartbeat = Promise.resolve();
	const timer = setInterval(() => {
		heartbeat = heartbeat
			.then(async () => {
				if (!(await renewClipCrawlLease(job))) leaseLost = true;
			})
			.catch(() => {
				leaseLost = true;
			});
	}, 30_000);
	timer.unref?.();
	try {
		const context = await crawlContext(job);
		const result = await syncOwnerClipCache(job.creator_id, { kind: job.kind, force: job.requested_at !== null, requestMarker: job.request_marker ?? undefined, requestBudget: context.seeding ? seedRequestBudget : requestBudget });
		await heartbeat;
		if (leaseLost) return;
		if (result?.status === "completed") {
			if (job.kind === "recent") await collectBroadcastMetadata(job.creator_id);
			if (result.retryAt) lagStore().budgetPauses[job.kind] += 1;
			const scheduled = await nextCrawlTime(job, context, result);
			// A slice that stopped to spare the Twitch bucket resumes once it resets.
			const pauseUntil = result.retryAt ? Date.parse(result.retryAt) : Number.NaN;
			const next = scheduled && Number.isFinite(pauseUntil) && pauseUntil > scheduled.getTime() ? new Date(pauseUntil) : scheduled;
			if (result.recentPending) await completeClipCrawlJob(job, next, undefined, true);
			else await completeClipCrawlJob(job, next);
			operationalCount("clipify.clip_cache.jobs", 1, { kind: job.kind, status: "completed" });
		} else {
			if (result?.status === "retry" && result.retryAt) lagStore().rateLimited[job.kind] += 1;
			const delay = result?.status === "busy" ? 5_000 : Math.min(900_000, 30_000 * 2 ** Math.min(job.failures, 5));
			const next = result?.retryAt ? new Date(Math.max(Date.now() + delay, Date.parse(result.retryAt))) : new Date(Date.now() + delay);
			await retryClipCrawlJob(job, result?.status ?? "unavailable", next);
			operationalCount("clipify.clip_cache.jobs", 1, { kind: job.kind, status: result?.status ?? "unavailable" });
		}
	} catch (error) {
		captureUnexpectedError(error, "clip-crawler", "job");
		if (!leaseLost) {
			try {
				await retryClipCrawlJob(job, "Crawl failed", new Date(Date.now() + Math.min(900_000, 30_000 * 2 ** Math.min(job.failures, 5))));
			} catch (retryError) {
				// The durable lease will expire; keep both failures instead of replacing the original.
				captureUnexpectedError(retryError, "clip-crawler", "reschedule");
				throw error;
			}
		}
		operationalCount("clipify.clip_cache.jobs", 1, { kind: job.kind, status: "failed" });
	} finally {
		clearInterval(timer);
		await heartbeat;
		operationalDuration("clipify.clip_cache.job.duration", Date.now() - started, { kind: job.kind });
	}
}

/** Claim only when a worker is free, sharing capacity with immediate manual refreshes. */
export async function runClipCrawlerBatch(options: { maxJobs?: number; creatorId?: string; kind?: CrawlJob["kind"] } = {}) {
	const maximum = Math.max(1, Math.min(clipCrawlBatchSize, Math.floor(options.maxJobs ?? clipCrawlBatchSize)));
	const deadline = Date.now() + 60_000;
	let claimed = 0;
	const owners = new Set<string>();
	async function worker() {
		if ((globalThis.__clipCrawlActiveWorkers ?? 0) >= concurrency) return;
		globalThis.__clipCrawlActiveWorkers = (globalThis.__clipCrawlActiveWorkers ?? 0) + 1;
		try {
			while (claimed < maximum && Date.now() < deadline) {
				// Reserve the batch slot before awaiting a claim so parallel workers cannot exceed it.
				claimed += 1;
				const sequence = globalThis.__clipCrawlClaimCounter ?? 0;
				globalThis.__clipCrawlClaimCounter = sequence + 1;
				const job = await claimClipCrawlJob({ preferManual: Boolean(options.creatorId) || sequence % 2 === 0, creatorId: options.creatorId, kind: options.kind });
				if (!job) break;
				owners.add(job.creator_id);
				await processJob(job);
			}
		} finally {
			globalThis.__clipCrawlActiveWorkers = (globalThis.__clipCrawlActiveWorkers ?? 1) - 1;
		}
	}
	const results = await Promise.allSettled(Array.from({ length: concurrency }, () => worker()));
	const failure = results.find((result) => result.status === "rejected");
	if (failure?.status === "rejected") throw failure.reason;
	// A targeted wake that found no free worker hands its job to the dispatcher right away.
	if (options.creatorId && owners.size === 0) nudgeClipCrawlDispatcher();
	return owners.size;
}

export type ClipCrawlDispatcherStats = {
	startedAt: string;
	slots: Record<CrawlKind, number>;
	running: Record<CrawlKind, number>;
	completed: number;
	borrowed: number;
	failures: number;
};
export type ClipCrawlDispatcher = { stats: ClipCrawlDispatcherStats; nudge: () => void; stop: () => Promise<void>; stopped: () => boolean };

/** Continuous per-process crawl loop; due jobs start as soon as a slot is free instead of on the next minute tick. */
export function startClipCrawlDispatcher(options: { idleMs?: number } = {}): ClipCrawlDispatcher {
	const existing = globalThis.__clipCrawlDispatcher;
	if (existing && !existing.stopped()) return existing;
	const idleMs = options.idleMs ?? 5_000;
	const slots = crawlSlots();
	const stats: ClipCrawlDispatcherStats = { startedAt: new Date().toISOString(), slots, running: { recent: 0, backfill: 0 }, completed: 0, borrowed: 0, failures: 0 };
	let stopped = false;
	let sleepers: Array<() => void> = [];
	const sleep = () =>
		new Promise<void>((resolve) => {
			const done = () => {
				clearTimeout(timer);
				sleepers = sleepers.filter((sleeper) => sleeper !== done);
				resolve();
			};
			const timer = setTimeout(done, idleMs);
			timer.unref?.();
			sleepers.push(done);
		});
	const nudge = () => [...sleepers].forEach((wake) => wake());

	async function claimFor(home: CrawlKind) {
		for (const kind of home === "recent" ? (["recent", "backfill"] as const) : (["backfill", "recent"] as const)) {
			const sequence = globalThis.__clipCrawlClaimCounter ?? 0;
			globalThis.__clipCrawlClaimCounter = sequence + 1;
			const job = await claimClipCrawlJob({ preferManual: sequence % 2 === 0, kind });
			if (job) return job;
		}
		return null;
	}

	async function slot(home: CrawlKind) {
		while (!stopped) {
			if ((globalThis.__clipCrawlActiveWorkers ?? 0) >= concurrency) {
				await sleep();
				continue;
			}
			// Reserve capacity before the claim so slots and wakes together never exceed the cap.
			globalThis.__clipCrawlActiveWorkers = (globalThis.__clipCrawlActiveWorkers ?? 0) + 1;
			let job: CrawlJob | null = null;
			try {
				job = await claimFor(home);
				if (job) {
					stats.running[job.kind] += 1;
					if (job.kind !== home) stats.borrowed += 1;
					await processJob(job);
					stats.completed += 1;
				}
			} catch (error) {
				stats.failures += 1;
				captureUnexpectedError(error, "clip-crawler", "dispatch");
			} finally {
				if (job) stats.running[job.kind] -= 1;
				globalThis.__clipCrawlActiveWorkers = (globalThis.__clipCrawlActiveWorkers ?? 1) - 1;
			}
			if (!job && !stopped) await sleep();
		}
	}

	const homes = [...Array<CrawlKind>(slots.recent).fill("recent"), ...Array<CrawlKind>(slots.backfill).fill("backfill")];
	const running = Promise.all(homes.map((home) => slot(home)));
	const dispatcher: ClipCrawlDispatcher = {
		stats,
		nudge,
		stopped: () => stopped,
		stop: async () => {
			stopped = true;
			nudge();
			await running;
			if (globalThis.__clipCrawlDispatcher === dispatcher) globalThis.__clipCrawlDispatcher = undefined;
		},
	};
	globalThis.__clipCrawlDispatcher = dispatcher;
	return dispatcher;
}

/** Stop the continuous crawl loop, e.g. when this node's database is no longer the primary. */
export async function stopClipCrawlDispatcher() {
	await globalThis.__clipCrawlDispatcher?.stop();
}

export function nudgeClipCrawlDispatcher() {
	globalThis.__clipCrawlDispatcher?.nudge();
}

export function getClipCrawlDispatcherStats() {
	return globalThis.__clipCrawlDispatcher?.stats ?? null;
}
