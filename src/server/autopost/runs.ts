import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, eq, exists, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, type DatabaseClient } from "@/db/client";
import { autopostAutomationsTable, autopostDestinationsTable, autopostPostsTable, autopostRunsTable, twitchCacheTable, usersTable } from "@/db/schema";
import { TwitchCacheType } from "@types";
import { withClipBroadcast } from "@lib/clipBroadcast";
import { autopostSettingsSchema, autopostVideoFormat, buildAutopostText, defaultAutopostSettings, rankAutopostCandidates, type AutopostClip, type AutopostProvider, type AutopostSettings } from "@lib/autopost";
import { resolveUserEntitlements, resolveUserEntitlementsForUsers } from "@lib/entitlements";
import { providerClipSchema } from "@/server/resources/clip-validation";
import { liveStatusFor, readLiveState, type EndedStream } from "@/server/clip-crawler/live-signals";
import { captureUnexpectedError } from "@lib/sentryServer";
import { AutopostError, renderAutopostClip, type RenderedClip } from "./render";
import { publishAutopost } from "./publishers";
import { creatorNotSuspended } from "./accounts";

/** The crawler rescans 10 and 30 minutes after a stream ends; clips keep arriving until then. */
export const AUTOPOST_SETTLE_MS = 35 * 60_000;
const RUN_LEASE_MS = 60_000;
const POST_LEASE_MS = 10 * 60_000;
/** A stream that starts this soon after the last one ended is the same stream after an interruption. */
const RESUMED_STREAM_MS = 60 * 60_000;
const LIVE_RECHECK_MS = 10 * 60_000;
/** Safety nets, so a stuck live status cannot hold posts back forever. */
const MAX_LIVE_WAIT_MS = 48 * 3600_000;
const MAX_UNKNOWN_WAIT_MS = 6 * 3600_000;
const MAX_POST_ATTEMPTS = 6;
/** Nobody wants clips of an old stream to appear at once after a long pause. */
const EXPIRE_QUEUED_MS = 24 * 3600_000;
/** A late post still goes out, but no longer pings anyone. */
const PING_WITHIN_MS = 6 * 3600_000;
/** Marks a claim whose video may already be on its way to the platform. */
const SENDING = "interrupted";
const PROCESSING_POLL_MS = 60_000;
const MAX_PROCESSING_POLLS = 60;

export function parseAutopostSettings(value: unknown): AutopostSettings {
	const parsed = autopostSettingsSchema.safeParse(value);
	return parsed.success ? parsed.data : defaultAutopostSettings();
}

/** Called while the shared live poll records its result, so no ended stream gets lost. A stream that was interrupted extends its waiting run instead of adding one. */
export async function enqueueAutopostRuns(ended: EndedStream[], now = Date.now(), executor: Pick<DatabaseClient, "select" | "insert" | "update"> = db) {
	if (!ended.length) return 0;
	const creatorIds = [...new Set(ended.map((stream) => stream.creatorId))];
	const automations = await executor
		.select({ id: autopostAutomationsTable.id, creatorId: autopostAutomationsTable.creatorId })
		.from(autopostAutomationsTable)
		.where(and(inArray(autopostAutomationsTable.creatorId, creatorIds), eq(autopostAutomationsTable.enabled, true), creatorNotSuspended(autopostAutomationsTable.creatorId)));
	if (!automations.length) return 0;
	const rows = automations.flatMap((automation) =>
		ended
			.filter((stream) => stream.creatorId === automation.creatorId)
			.map((stream) => {
				const endedAt = new Date(stream.endedAt);
				const started = stream.startedAt ? new Date(stream.startedAt) : null;
				// Without a known start, the minute the stream ended identifies it.
				const startedAt = started && Number.isFinite(started.getTime()) && started < endedAt ? started : new Date(Math.floor(endedAt.getTime() / 60_000) * 60_000);
				return { automationId: automation.id, creatorId: automation.creatorId, streamStartedAt: startedAt, streamEndedAt: endedAt, dueAt: new Date(Math.max(now, endedAt.getTime()) + AUTOPOST_SETTLE_MS) };
			}),
	);
	let queued = 0;
	for (const row of rows) {
		const end = { streamEndedAt: row.streamEndedAt, dueAt: row.dueAt, updatedAt: new Date(now) };
		const pending = eq(autopostRunsTable.status, "pending");
		const resumed = await executor
			.update(autopostRunsTable)
			.set(end)
			.where(and(eq(autopostRunsTable.automationId, row.automationId), pending, lte(autopostRunsTable.streamStartedAt, row.streamStartedAt), gte(autopostRunsTable.streamEndedAt, new Date(row.streamStartedAt.getTime() - RESUMED_STREAM_MS)), lte(autopostRunsTable.streamEndedAt, row.streamEndedAt)))
			.returning({ id: autopostRunsTable.id });
		if (resumed.length) {
			queued++;
			continue;
		}
		const inserted = await executor
			.insert(autopostRunsTable)
			.values(row)
			.onConflictDoUpdate({ target: [autopostRunsTable.automationId, autopostRunsTable.streamStartedAt], set: end, setWhere: pending })
			.returning({ id: autopostRunsTable.id });
		queued += inserted.length;
	}
	return queued;
}

type ProviderClip = z.infer<typeof providerClipSchema> & { vod_offset?: number | null };
export async function readStreamClips(creatorId: string, startedAt: Date, endedAt: Date): Promise<ProviderClip[]> {
	const rows = await db
		.select({ value: twitchCacheTable.value })
		.from(twitchCacheTable)
		.where(and(eq(twitchCacheTable.type, TwitchCacheType.Clip), sql`starts_with(${twitchCacheTable.key}, ${`clip:${creatorId}:`})`, or(isNull(twitchCacheTable.expiresAt), gt(twitchCacheTable.expiresAt, new Date()))));
	const from = startedAt.getTime() - 60_000;
	const until = endedAt.getTime() + AUTOPOST_SETTLE_MS;
	const clips = new Map<string, ProviderClip>();
	for (const row of rows) {
		let stored: unknown;
		try {
			stored = JSON.parse(row.value);
		} catch {
			continue;
		}
		const record = stored && typeof stored === "object" ? (stored as { clip?: unknown; unavailable?: boolean }) : null;
		if (!record || record.unavailable) continue;
		const parsed = providerClipSchema.extend({ vod_offset: z.number().finite().nonnegative().nullable().optional() }).safeParse(record.clip ?? record);
		if (!parsed.success || parsed.data.broadcaster_id !== creatorId) continue;
		const created = Date.parse(parsed.data.created_at);
		if (created < from || created > until) continue;
		clips.set(parsed.data.id, withClipBroadcast(parsed.data, stored));
	}
	return [...clips.values()];
}

export async function readStoredClip(creatorId: string, clipId: string): Promise<ProviderClip | null> {
	const [row] = await db
		.select({ value: twitchCacheTable.value })
		.from(twitchCacheTable)
		.where(and(eq(twitchCacheTable.type, TwitchCacheType.Clip), eq(twitchCacheTable.key, `clip:${creatorId}:${clipId}`)))
		.limit(1);
	if (!row) return null;
	try {
		const stored = JSON.parse(row.value) as { clip?: unknown; unavailable?: boolean };
		if (stored?.unavailable) return null;
		const parsed = providerClipSchema.safeParse(stored.clip ?? stored);
		return parsed.success && parsed.data.id === clipId && parsed.data.broadcaster_id === creatorId ? parsed.data : null;
	} catch {
		return null;
	}
}

function toAutopostClip(clip: ProviderClip): AutopostClip {
	const views = "view_count" in clip && typeof (clip as { view_count?: unknown }).view_count === "number" ? (clip as { view_count: number }).view_count : 0;
	return { id: clip.id, title: clip.title, views, duration: clip.duration, createdAt: clip.created_at, vodOffsetSeconds: clip.vod_offset ?? null, clipperId: clip.creator_id ?? "", clipperName: clip.creator_name ?? "", gameId: clip.game_id ?? "" };
}

/** Free plans post the single best clip to their first destination, which keeps the Clipify mark visible. */
export function planDestinations<T extends { createdAt: Date; id: string }>(destinations: T[], proAccess: boolean, settings: AutopostSettings) {
	const ordered = [...destinations].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
	return proAccess ? { destinations: ordered, maxClips: settings.maxClipsPerStream } : { destinations: ordered.slice(0, 1), maxClips: 1 };
}

type LiveStatusReader = (creatorId: string, now: number) => Promise<ReturnType<typeof liveStatusFor>>;
const readLiveStatus: LiveStatusReader = async (creatorId, now) => liveStatusFor(await readLiveState(now), creatorId, now);

/** When to look again if the stream may still be running, or null when the posts can be built. */
export function waitForStreamEnd(status: Awaited<ReturnType<LiveStatusReader>>, streamEndedAt: Date, now: number) {
	const waited = now - streamEndedAt.getTime();
	if ((status.state === "live" && waited < MAX_LIVE_WAIT_MS) || (status.state === "unknown" && waited < MAX_UNKNOWN_WAIT_MS)) return new Date(now + LIVE_RECHECK_MS);
	// The stream went on after this run was queued and has only just ended; late clips are still arriving.
	if (status.state === "offline" && status.endedAt && status.endedAt > streamEndedAt.getTime() && now < status.endedAt + AUTOPOST_SETTLE_MS) return new Date(status.endedAt + AUTOPOST_SETTLE_MS);
	return null;
}

async function buildRun(run: typeof autopostRunsTable.$inferSelect, liveStatus: LiveStatusReader, now: number): Promise<number | { waitUntil: Date }> {
	const [automation] = await db.select().from(autopostAutomationsTable).where(eq(autopostAutomationsTable.id, run.automationId)).limit(1);
	if (!automation?.enabled) return 0;
	const [creator] = await db
		.select({ id: usersTable.id, plan: usersTable.plan, username: usersTable.username, disabled: usersTable.disabled })
		.from(usersTable)
		.where(and(eq(usersTable.id, run.creatorId), creatorNotSuspended(usersTable.id)))
		.limit(1);
	if (!creator || creator.disabled) return 0;
	const waitUntil = waitForStreamEnd(await liveStatus(run.creatorId, now), run.streamEndedAt, now);
	if (waitUntil) return { waitUntil };
	const settings = parseAutopostSettings(automation.settings);
	const destinations = await db
		.select()
		.from(autopostDestinationsTable)
		.where(and(eq(autopostDestinationsTable.automationId, automation.id), eq(autopostDestinationsTable.enabled, true)));
	const entitlement = await resolveUserEntitlements(creator);
	const plan = planDestinations(destinations, entitlement.proAccess, settings);
	if (!plan.destinations.length) return 0;
	const clips = await readStreamClips(run.creatorId, run.streamStartedAt, run.streamEndedAt);
	const byId = new Map(clips.map((clip) => [clip.id, clip]));
	const candidates = rankAutopostCandidates(clips.map(toAutopostClip), { ...settings, maxClipsPerStream: plan.maxClips });
	const values = plan.destinations.flatMap((destination) =>
		candidates.map((candidate, index) => {
			const clip = byId.get(candidate.clip.id)!;
			const provider = destination.provider as AutopostProvider;
			const { color, buttonLabel, moreClips, roleId } = settings.templates.discord;
			const { category, notifySubscribers, madeForKids } = settings.templates.youtube;
			const text = buildAutopostText(provider, settings.templates[provider], { title: clip.title, channel: creator.username, clipper: candidate.clip.clipperName || creator.username, views: candidate.clip.views, link: clip.url ?? `https://clips.twitch.tv/${clip.id}` });
			return {
				runId: run.id,
				destinationId: destination.id,
				creatorId: run.creatorId,
				clipId: clip.id,
				clipTitle: Array.from(clip.title).slice(0, 255).join(""),
				clipThumbnailUrl: "thumbnail_url" in clip && typeof (clip as { thumbnail_url?: unknown }).thumbnail_url === "string" ? (clip as { thumbnail_url: string }).thumbnail_url : null,
				clippers: candidate.clippers.slice(0, 20),
				rank: index + 1,
				title: text.title,
				caption: text.caption,
				// Roles are pinged once per stream, with the best clip.
				options: provider === "discord" ? { color, buttonLabel, moreClips, roleId: index === 0 ? roleId : null, pingCaption: index === 0 } : provider === "youtube" ? { category, notifySubscribers, madeForKids } : {},
				status: destination.mode === "automatic" ? "queued" : "awaiting_approval",
			};
		}),
	);
	if (values.length) await db.insert(autopostPostsTable).values(values).onConflictDoNothing();
	return candidates.length;
}

/** Turns due stream runs into posts. Claims commit before any provider work. */
export async function processAutopostRuns(input: { now?: Date; batchSize?: number } = {}, deps: { liveStatus: LiveStatusReader } = { liveStatus: readLiveStatus }) {
	const now = input.now ?? new Date();
	const worker = randomUUID();
	const runs = await db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(autopostRunsTable)
			.where(or(and(eq(autopostRunsTable.status, "pending"), lte(autopostRunsTable.dueAt, now)), and(eq(autopostRunsTable.status, "claimed"), lte(autopostRunsTable.claimExpiresAt, now))))
			.orderBy(asc(autopostRunsTable.dueAt))
			.limit(input.batchSize ?? 10)
			.for("update", { skipLocked: true });
		for (const run of rows)
			await tx
				.update(autopostRunsTable)
				.set({ status: "claimed", claimedBy: worker, claimExpiresAt: new Date(now.getTime() + RUN_LEASE_MS), attempts: run.attempts + 1, updatedAt: now })
				.where(eq(autopostRunsTable.id, run.id));
		return rows;
	});
	for (const run of runs) {
		let status: "done" | "failed" | "pending" = "done";
		let candidateCount = 0;
		let lastError: string | null = null;
		let attempts = run.attempts + 1;
		let dueAt = run.dueAt;
		try {
			const built = await buildRun(run, deps.liveStatus, now.getTime());
			if (typeof built === "number") candidateCount = built;
			else {
				// Waiting for the stream to end is not a failed attempt.
				status = "pending";
				attempts = run.attempts;
				dueAt = built.waitUntil;
			}
		} catch (error) {
			captureUnexpectedError(error, "autopost", "build-run");
			dueAt = new Date(now.getTime() + 5 * 60_000 * (run.attempts + 1));
			status = run.attempts + 1 >= 5 ? "failed" : "pending";
			lastError = "run_failed";
		}
		await db
			.update(autopostRunsTable)
			.set({ status, candidateCount, lastError, attempts, claimedBy: null, claimExpiresAt: null, dueAt, updatedAt: new Date() })
			.where(and(eq(autopostRunsTable.id, run.id), eq(autopostRunsTable.claimedBy, worker)));
	}
	return runs.length;
}

const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short" });
const QUARTER_HOUR_MS = 15 * 60_000;
/** YouTube resets the daily quota at midnight Pacific Time. */
export function nextYouTubeQuotaReset(now: number) {
	const today = pacificDay.format(now);
	let next = Math.floor(now / QUARTER_HOUR_MS) * QUARTER_HOUR_MS + QUARTER_HOUR_MS;
	while (pacificDay.format(next) === today) next += QUARTER_HOUR_MS;
	return next;
}

/** While the shared quota is used up, further uploads wait for the same reset instead of rendering in vain. */
async function youtubeQuotaPausedUntil() {
	const [paused] = await db
		.select({ until: autopostPostsTable.scheduledAt })
		.from(autopostPostsTable)
		.where(and(eq(autopostPostsTable.status, "queued"), eq(autopostPostsTable.lastError, "youtube_quota"), gt(autopostPostsTable.scheduledAt, new Date())))
		.orderBy(asc(autopostPostsTable.scheduledAt))
		.limit(1);
	return paused?.until ?? null;
}

export function retryDelayMs(code: string, attempts: number, now = Date.now()) {
	if (code === "youtube_quota") return nextYouTubeQuotaReset(now) - now + 5 * 60_000;
	if (code === "youtube_channel_limit") return 6 * 3600_000;
	if (code.endsWith("_rate_limited") || code === "rate_limited") return 15 * 60_000;
	return Math.min(3600_000, 60_000 * 2 ** Math.min(attempts, 6));
}

/** Queued posts wait while their automation, their place or the account is off. */
const canPost = () =>
	and(
		creatorNotSuspended(autopostPostsTable.creatorId),
		exists(
			db
				.select({ found: sql`1` })
				.from(autopostDestinationsTable)
				.innerJoin(autopostAutomationsTable, eq(autopostAutomationsTable.id, autopostDestinationsTable.automationId))
				.where(and(eq(autopostDestinationsTable.id, autopostPostsTable.destinationId), eq(autopostDestinationsTable.enabled, true), eq(autopostAutomationsTable.enabled, true))),
		),
	);

type PostDependencies = { render: typeof renderAutopostClip; publish: typeof publishAutopost };

/** Pro posts overtake Free posts that became due up to this much earlier. A head start instead of a strict order, so Free posts always get their turn. */
const PRO_HEAD_START_MINUTES = 60;

async function proCreatorsWaiting(now: Date) {
	const creators = await db
		.selectDistinct({ id: usersTable.id, plan: usersTable.plan })
		.from(autopostPostsTable)
		.innerJoin(usersTable, eq(usersTable.id, autopostPostsTable.creatorId))
		.where(and(eq(autopostPostsTable.status, "queued"), lte(autopostPostsTable.scheduledAt, now)));
	if (creators.length < 2) return [];
	const entitlements = await resolveUserEntitlementsForUsers(creators);
	return creators.filter(({ id }) => entitlements.get(id)?.proAccess).map(({ id }) => id);
}

/** Emergency brake, about two hours of work: from here on every video renders with 30 fps, so the queue drains faster. */
const BUSY_QUEUE_POSTS = 150;

const queueIsBusy = async () => (await db.$count(autopostPostsTable, and(eq(autopostPostsTable.status, "queued"), lte(autopostPostsTable.scheduledAt, new Date()), canPost()))) >= BUSY_QUEUE_POSTS;

/** Publishes queued posts and polls posts the platform is still processing. */
export async function processAutopostPosts(input: { now?: Date; batchSize?: number; signal?: AbortSignal } = {}, deps: PostDependencies = { render: renderAutopostClip, publish: publishAutopost }) {
	const now = input.now ?? new Date();
	const started = Date.now();
	const worker = randomUUID();
	await db
		.update(autopostPostsTable)
		.set({ status: "dismissed", lastError: "expired", updatedAt: now })
		.where(and(eq(autopostPostsTable.status, "queued"), lt(autopostPostsTable.scheduledAt, new Date(now.getTime() - EXPIRE_QUEUED_MS))));
	// The server stopped while sending. The platform may have the video, so only the creator can decide to send it again.
	await db
		.update(autopostPostsTable)
		.set({ status: "failed", claimedBy: null, claimExpiresAt: null, updatedAt: now })
		.where(and(eq(autopostPostsTable.status, "claimed"), eq(autopostPostsTable.lastError, SENDING), lte(autopostPostsTable.claimExpiresAt, now)));
	const pro = await proCreatorsWaiting(now);
	const dueAt = pro.length ? sql`${autopostPostsTable.scheduledAt} - CASE WHEN ${inArray(autopostPostsTable.creatorId, pro)} THEN ${`${PRO_HEAD_START_MINUTES} minutes`}::interval ELSE interval '0' END` : autopostPostsTable.scheduledAt;
	const claimed = await db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(autopostPostsTable)
			.where(or(and(eq(autopostPostsTable.status, "queued"), lte(autopostPostsTable.scheduledAt, now), canPost()), and(eq(autopostPostsTable.status, "processing"), lte(autopostPostsTable.scheduledAt, now)), and(eq(autopostPostsTable.status, "claimed"), lte(autopostPostsTable.claimExpiresAt, now))))
			// After a pause many posts are due at once; every creator's best clip goes first.
			.orderBy(asc(dueAt), asc(autopostPostsTable.rank))
			.limit(input.batchSize ?? 3)
			.for("update", { skipLocked: true });
		for (const post of rows)
			await tx
				.update(autopostPostsTable)
				.set({ status: "claimed", claimedBy: worker, claimExpiresAt: new Date(now.getTime() + POST_LEASE_MS), attempts: post.attempts + 1, updatedAt: now })
				.where(eq(autopostPostsTable.id, post.id));
		return rows;
	});
	const renders = new Map<string, Promise<RenderedClip>>();
	for (const post of claimed) {
		const mine = and(eq(autopostPostsTable.id, post.id), eq(autopostPostsTable.claimedBy, worker));
		try {
			// The batch shares one claim. Earlier posts may have used it up, and then another worker owns this one.
			const [held] = await db
				.update(autopostPostsTable)
				.set({ claimExpiresAt: new Date(now.getTime() + (Date.now() - started) + POST_LEASE_MS) })
				.where(mine)
				.returning({ id: autopostPostsTable.id });
			if (!held) continue;
			const signal = AbortSignal.any([...(input.signal ? [input.signal] : []), AbortSignal.timeout(POST_LEASE_MS - 30_000)]);
			const startSending = async () => {
				const [sending] = await db.update(autopostPostsTable).set({ lastError: SENDING }).where(mine).returning({ id: autopostPostsTable.id });
				return Boolean(sending);
			};
			const update = await publishClaimedPost(post, renders, signal, deps, startSending, input.signal);
			if (!update) continue;
			await recordOutcome(() =>
				db
					.update(autopostPostsTable)
					.set({ ...update, claimedBy: null, claimExpiresAt: null, updatedAt: new Date() })
					.where(mine),
			);
		} catch (error) {
			// One post must not keep the rest of the batch from being published.
			captureUnexpectedError(error, "autopost", "record-post");
		}
	}
	return claimed.length;
}

/** The message is already public at this point: losing the outcome would publish it a second time. */
async function recordOutcome(write: () => Promise<unknown>) {
	for (let attempt = 1; ; attempt++) {
		try {
			await write();
			return;
		} catch (error) {
			if (attempt === 3) throw error;
			await new Promise((resolve) => setTimeout(resolve, attempt * 500));
		}
	}
}

/** TikTok renders without the Clipify mark, Discord within its upload limit and YouTube in higher quality. */
const renderVariant = (provider: AutopostProvider) => (provider === "instagram" ? "shared" : provider);

async function publishClaimedPost(post: typeof autopostPostsTable.$inferSelect, renders: Map<string, Promise<RenderedClip>>, signal: AbortSignal, deps: PostDependencies, startSending: () => Promise<boolean>, shutdown?: AbortSignal): Promise<Partial<typeof autopostPostsTable.$inferInsert> | null> {
	const wasProcessing = Boolean(post.externalId) && !post.postedAt;
	let claimLost = false;
	try {
		const [destination] = await db.select({ destination: autopostDestinationsTable, automation: autopostAutomationsTable }).from(autopostDestinationsTable).innerJoin(autopostAutomationsTable, eq(autopostAutomationsTable.id, autopostDestinationsTable.automationId)).where(eq(autopostDestinationsTable.id, post.destinationId)).limit(1);
		if (!destination) return null;
		// Switched off since the claim: the post waits. A video the platform already has is followed to its end.
		if (!wasProcessing && (!destination.automation.enabled || !destination.destination.enabled)) return { status: "queued", attempts: post.attempts, lastError: null };
		if (destination.destination.provider === "youtube") {
			const pausedUntil = await youtubeQuotaPausedUntil();
			if (pausedUntil) return { status: "queued", attempts: post.attempts, lastError: "youtube_quota", scheduledAt: pausedUntil };
		}
		const settings = parseAutopostSettings(destination.automation.settings);
		const clip = await readStoredClip(post.creatorId, post.clipId);
		if (!clip && !wasProcessing) return { status: "failed", lastError: "clip_unavailable" };
		const video = async () => {
			const provider = destination.destination.provider as AutopostProvider;
			const format = autopostVideoFormat(provider, settings.templates);
			const key = `${post.clipId}:${settings.layoutId ?? ""}:${renderVariant(provider)}:${format}`;
			let rendered = renders.get(key);
			if (!rendered) {
				const busy = await queueIsBusy();
				rendered = deps.render({ creatorId: post.creatorId, clip: clip!, layoutId: settings.layoutId, format, provider, busy, signal });
				renders.set(key, rendered);
			}
			const file = await rendered;
			if (!(await startSending())) {
				claimLost = true;
				throw new AutopostError("claim_lost");
			}
			return file;
		};
		const late = Date.now() - post.scheduledAt.getTime() > PING_WITHIN_MS;
		const result = await deps.publish(
			{ creatorId: post.creatorId, provider: destination.destination.provider as AutopostProvider, connectionId: destination.destination.connectionId, runnerConnectionId: destination.destination.runnerConnectionId, target: destination.destination.target, privacy: destination.destination.privacy },
			{ id: post.id, title: post.title, caption: post.caption, clipUrl: clip?.url ?? `https://clips.twitch.tv/${post.clipId}`, thumbnailUrl: post.clipThumbnailUrl, options: late ? { ...post.options, roleId: null, pingCaption: false } : post.options, externalId: post.externalId },
			video,
			signal,
		);
		if (result.status === "processing") {
			if (wasProcessing && post.attempts + 1 > MAX_PROCESSING_POLLS) return { status: "failed", lastError: "processing_timeout" };
			// Polls are counted from the upload on, not together with failed upload attempts.
			return { status: "processing", externalId: result.externalId, scheduledAt: new Date(Date.now() + PROCESSING_POLL_MS), lastError: null, ...(wasProcessing ? {} : { attempts: 0 }) };
		}
		return { status: "posted", externalId: result.externalId, externalUrl: result.externalUrl, postedAt: new Date(), lastError: null };
	} catch (error) {
		if (claimLost) return null;
		const code = error instanceof AutopostError ? error.code : "unexpected";
		if (!(error instanceof AutopostError) && !shutdown?.aborted) captureUnexpectedError(error, "autopost", "publish-post");
		const retryable = error instanceof AutopostError ? error.retryable : true;
		if (!retryable || post.attempts + 1 >= (wasProcessing ? MAX_PROCESSING_POLLS : MAX_POST_ATTEMPTS)) {
			// Only a video the platform refused, or Instagram never published, may be sent again; for everything else a retry asks for its state first.
			return { status: "failed", lastError: code.slice(0, 80), ...(code.endsWith("_processing_failed") || code === "instagram_post_limit" ? { externalId: null } : {}) };
		}
		return { status: wasProcessing ? "processing" : "queued", lastError: code.slice(0, 80), scheduledAt: new Date(Date.now() + retryDelayMs(code, post.attempts)) };
	}
}
