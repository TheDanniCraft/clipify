/** @jest-environment node */
import type { CrawlJob } from "@/server/clip-crawler/queue";
const syncOwnerClipCache = jest.fn();
const archive = jest.fn().mockResolvedValue({ ok: true });
jest.mock("@/server/broadcast-archive", () => ({ syncBroadcastArchive: (...args: unknown[]) => archive(...args) }));
const claim = jest.fn(),
	complete = jest.fn(),
	retry = jest.fn(),
	renew = jest.fn();
jest.mock("server-only", () => ({}));
jest.mock("@/app/actions/twitch", () => ({ syncOwnerClipCache: (...args: unknown[]) => syncOwnerClipCache(...args) }));
const dbQuery = jest.fn();
jest.mock("@/db/client", () => ({ dbPool: { query: (...args: unknown[]) => dbQuery(...args) } }));
const liveState = jest.fn();
jest.mock("@/server/clip-crawler/live-signals", () => ({ readLiveState: () => liveState(), liveStatusFor: jest.requireActual("@/server/clip-crawler/live-signals").liveStatusFor }));
jest.mock("@/app/lib/sentryServer", () => ({ captureUnexpectedError: jest.fn() }));
jest.mock("@/app/lib/operationalHealth", () => ({ operationalCount: jest.fn(), operationalDuration: jest.fn() }));
jest.mock("@/server/clip-crawler/queue", () => ({ claimClipCrawlJob: (...args: unknown[]) => claim(...args), completeClipCrawlJob: (...args: unknown[]) => complete(...args), retryClipCrawlJob: (...args: unknown[]) => retry(...args), renewClipCrawlLease: (...args: unknown[]) => renew(...args) }));
import { crawlSlots, getClipCrawlDispatcherStats, getClipCrawlLagStats, runClipCrawlerBatch, startClipCrawlDispatcher, stopClipCrawlDispatcher } from "@/server/clip-crawler/worker";
const job = (id: string): CrawlJob => ({ creator_id: id, kind: "recent", requested_at: null, request_marker: null, lease_id: "lease", failures: 0 });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
beforeEach(() => {
	jest.clearAllMocks();
	archive.mockResolvedValue({ ok: true });
	globalThis.__clipCrawlActiveWorkers = 0;
	globalThis.__clipCrawlClaimCounter = 0;
	claim.mockResolvedValue(null);
	complete.mockResolvedValue(true);
	retry.mockResolvedValue(true);
	renew.mockResolvedValue(true);
	syncOwnerClipCache.mockResolvedValue({ status: "completed" });
	dbQuery.mockResolvedValue({ rows: [{ seeding: false, signed_up_at: new Date(Date.now() - 400 * 86_400_000), last_active_at: new Date() }] });
	liveState.mockResolvedValue(null);
});
test("a batch claims at most 50 jobs and runs at most four provider jobs concurrently", async () => {
	let count = 0,
		active = 0,
		maximum = 0;
	claim.mockImplementation(async () => job(String(count++)));
	syncOwnerClipCache.mockImplementation(async () => {
		active++;
		maximum = Math.max(maximum, active);
		await flush();
		active--;
		return { status: "completed" };
	});
	expect(await runClipCrawlerBatch()).toBe(50);
	expect(claim).toHaveBeenCalledTimes(50);
	expect(maximum).toBe(4);
	expect(complete).toHaveBeenCalledTimes(50);
	expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
	expect(claim.mock.calls.slice(0, 4).map(([options]) => options.preferManual)).toEqual([true, false, true, false]);
});
test("manual wakeups share capacity with an existing batch", async () => {
	let finish!: () => void;
	const waiting = new Promise<void>((resolve) => {
		finish = resolve;
	});
	claim.mockImplementation(async () => job("creator"));
	syncOwnerClipCache.mockImplementation(async () => {
		await waiting;
		return { status: "completed" };
	});
	const running = runClipCrawlerBatch({ maxJobs: 4 });
	await flush();
	expect(await runClipCrawlerBatch({ creatorId: "manual", maxJobs: 1 })).toBe(0);
	expect(syncOwnerClipCache).toHaveBeenCalledTimes(4);
	finish();
	await running;
	expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
});
test("Twitch rate-limit deadlines delay retry rather than completing a job", async () => {
	claim.mockResolvedValueOnce(job("rate-limited"));
	const deadline = new Date(Date.now() + 120000).toISOString();
	syncOwnerClipCache.mockResolvedValue({ status: "retry", retryAt: deadline });
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(complete).not.toHaveBeenCalled();
	expect(retry.mock.calls[0][2].toISOString()).toBe(deadline);
});
test("completed history stops rescheduling while recent scans remain enabled", async () => {
	const history = { ...job("creator"), kind: "backfill" };
	claim.mockResolvedValueOnce(history);
	syncOwnerClipCache.mockResolvedValue({ status: "completed", backfillComplete: true });
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(complete).toHaveBeenCalledWith(history, null);
});
test("worker failure leaves a retry and releases process capacity", async () => {
	claim.mockResolvedValueOnce(job("failure"));
	syncOwnerClipCache.mockRejectedValue(new Error("Provider failed"));
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(retry).toHaveBeenCalledWith(expect.anything(), "Crawl failed", expect.any(Date));
	expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
});
test("a lost heartbeat prevents the old worker from completing or retrying the lease", async () => {
	jest.useFakeTimers();
	try {
		let finish!: () => void;
		const waiting = new Promise<void>((resolve) => {
			finish = resolve;
		});
		claim.mockResolvedValueOnce(job("lost-lease"));
		renew.mockResolvedValue(false);
		syncOwnerClipCache.mockImplementation(async () => {
			await waiting;
			return { status: "completed" };
		});
		const running = runClipCrawlerBatch({ maxJobs: 1 });
		await jest.advanceTimersByTimeAsync(30000);
		finish();
		await running;
		expect(renew).toHaveBeenCalledTimes(1);
		expect(complete).not.toHaveBeenCalled();
		expect(retry).not.toHaveBeenCalled();
	} finally {
		jest.useRealTimers();
	}
});

test("claim failure drains already-running work before the batch rejects", async () => {
	let finish!: () => void;
	const waiting = new Promise<void>((resolve) => {
		finish = resolve;
	});
	claim.mockResolvedValueOnce(job("running")).mockRejectedValueOnce(new Error("Claim failed"));
	syncOwnerClipCache.mockImplementation(async () => {
		await waiting;
		return { status: "completed" };
	});
	let ended = false;
	const running = runClipCrawlerBatch({ maxJobs: 4 }).catch((error) => {
		ended = true;
		throw error;
	});
	const rejected = expect(running).rejects.toThrow("Claim failed");
	await flush();
	expect(ended).toBe(false);
	finish();
	await rejected;
	expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
});

test("a slow batch stops claiming after one minute and drains its current jobs", async () => {
	let clock = Date.now();
	const time = jest.spyOn(Date, "now").mockImplementation(() => clock);
	try {
		let count = 0;
		claim.mockImplementation(async () => job(String(count++)));
		syncOwnerClipCache.mockImplementation(async () => {
			clock += 61000;
			return { status: "completed" };
		});
		expect(await runClipCrawlerBatch()).toBe(4);
		expect(claim).toHaveBeenCalledTimes(4);
		expect(complete).toHaveBeenCalledTimes(4);
		expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
	} finally {
		time.mockRestore();
	}
});

test("collects stream metadata after a successful recent crawl without failing clip work on provider outage", async () => {
	claim.mockResolvedValueOnce(job("creator"));
	archive.mockResolvedValueOnce({ ok: false, code: "RATE_LIMITED" });
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(archive).toHaveBeenCalledWith("creator");
	expect(complete).toHaveBeenCalledTimes(1);
	expect(retry).not.toHaveBeenCalled();
});

test("a retry-write outage retains the original failure and releases capacity", async () => {
	const original = new Error("Provider failed");
	claim.mockResolvedValueOnce(job("failure"));
	syncOwnerClipCache.mockRejectedValueOnce(original);
	retry.mockRejectedValueOnce(new Error("the database system is shutting down"));
	await expect(runClipCrawlerBatch({ maxJobs: 1 })).rejects.toThrow("Provider failed");
	expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
	expect(complete).not.toHaveBeenCalled();
});

test("targeted wakeups claim only the requested job kind for that creator", async () => {
	await runClipCrawlerBatch({ creatorId: "new-creator", kind: "backfill", maxJobs: 1 });
	expect(claim).toHaveBeenCalledWith({ preferManual: true, creatorId: "new-creator", kind: "backfill" });
});

test("a new creator's unfinished history uses the larger seed budget and stays due", async () => {
	const history = { ...job("new-creator"), kind: "backfill" as const };
	claim.mockResolvedValueOnce(history);
	dbQuery.mockResolvedValue({ rows: [{ seeding: true, signed_up_at: new Date(), last_active_at: null }] });
	syncOwnerClipCache.mockResolvedValue({ status: "completed", backfillComplete: false });
	const before = Date.now();
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(syncOwnerClipCache).toHaveBeenCalledWith("new-creator", expect.objectContaining({ kind: "backfill", requestBudget: 25 }));
	const next = complete.mock.calls[0][1] as Date;
	expect(next.getTime() - before).toBeLessThan(1000);
});

test("established creators keep the ordinary budget and history cadence", async () => {
	const history = { ...job("old-creator"), kind: "backfill" as const };
	claim.mockResolvedValueOnce(history);
	dbQuery.mockResolvedValue({ rows: [{ seeding: false, signed_up_at: new Date(Date.now() - 400 * 86_400_000), last_active_at: null }] });
	syncOwnerClipCache.mockResolvedValue({ status: "completed", backfillComplete: false });
	const before = Date.now();
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect(syncOwnerClipCache).toHaveBeenCalledWith("old-creator", expect.objectContaining({ requestBudget: 5 }));
	expect((complete.mock.calls[0][1] as Date).getTime() - before).toBeGreaterThanOrEqual(300_000);
});

test("operators can raise crawl concurrency above the old cap of four", async () => {
	const previous = process.env.CLIP_CRAWL_CONCURRENCY;
	process.env.CLIP_CRAWL_CONCURRENCY = "8";
	try {
		let isolated!: typeof import("@/server/clip-crawler/worker");
		jest.isolateModules(() => {
			isolated = require("@/server/clip-crawler/worker");
		});
		let count = 0,
			active = 0,
			maximum = 0;
		claim.mockImplementation(async () => job(String(count++)));
		syncOwnerClipCache.mockImplementation(async () => {
			active++;
			maximum = Math.max(maximum, active);
			await flush();
			active--;
			return { status: "completed" };
		});
		await isolated.runClipCrawlerBatch({ maxJobs: 16 });
		expect(maximum).toBe(8);
	} finally {
		if (previous === undefined) delete process.env.CLIP_CRAWL_CONCURRENCY;
		else process.env.CLIP_CRAWL_CONCURRENCY = previous;
	}
});

describe("recent-scan cadence", () => {
	const DAY = 86_400_000;
	const delayFor = async (patch: { lastActiveAt?: Date | null; idleStreak?: number; live?: Record<string, object>; endedAt?: Record<string, string>; stale?: boolean }) => {
		claim.mockResolvedValueOnce(job("creator"));
		dbQuery.mockResolvedValue({ rows: [{ seeding: false, signed_up_at: new Date(Date.now() - 400 * DAY), last_active_at: patch.lastActiveAt ?? null }] });
		liveState.mockResolvedValue({ updatedAt: new Date(Date.now() - (patch.stale ? 10 * 60_000 : 1000)).toISOString(), live: patch.live ?? {}, endedAt: patch.endedAt ?? {} });
		syncOwnerClipCache.mockResolvedValue({ status: "completed", idleStreak: patch.idleStreak ?? 0 });
		const before = Date.now();
		await runClipCrawlerBatch({ maxJobs: 1 });
		return (complete.mock.calls.at(-1)![1] as Date).getTime() - before;
	};

	test("live creators are rescanned within two minutes", async () => {
		expect(await delayFor({ live: { creator: {} }, idleStreak: 9 })).toBeLessThan(2 * 60_000);
	});

	test("dormant creators back off after scans that find nothing", async () => {
		const delay = await delayFor({ idleStreak: 3 });
		expect(delay).toBeGreaterThan(3 * 60 * 60_000);
		expect(delay).toBeLessThan(5 * 60 * 60_000);
	});

	test("creators using their overlay today stay on the ten-minute tier", async () => {
		const delay = await delayFor({ lastActiveAt: new Date(), idleStreak: 6 });
		expect(delay).toBeGreaterThan(8 * 60_000);
		expect(delay).toBeLessThan(12 * 60_000);
	});

	test("a stale live snapshot keeps dormant creators within 15 minutes", async () => {
		expect(await delayFor({ idleStreak: 6, stale: true })).toBeLessThanOrEqual(15 * 60_000 * 1.15);
	});

	test("a stream that just ended is rescanned ten minutes after it ended", async () => {
		const delay = await delayFor({ idleStreak: 6, endedAt: { creator: new Date(Date.now() - 60_000).toISOString() } });
		expect(delay).toBeGreaterThan(8 * 60_000);
		expect(delay).toBeLessThanOrEqual(9 * 60_000 + 1000);
	});
});

describe("continuous dispatcher", () => {
	const until = async (condition: () => boolean) => {
		for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise((resolve) => setTimeout(resolve, 2));
		expect(condition()).toBe(true);
	};
	afterEach(async () => {
		await globalThis.__clipCrawlDispatcher?.stop();
		delete process.env.CLIP_CRAWL_SLOTS;
	});

	test("slot settings fall back to defaults and ignore invalid classes", () => {
		expect(crawlSlots(undefined)).toEqual({ recent: 3, backfill: 1 });
		expect(crawlSlots("recent:2, backfill:0, seed:9, recent:x")).toEqual({ recent: 2, backfill: 0 });
		expect(crawlSlots("recent:0,backfill:0")).toEqual({ recent: 1, backfill: 0 });
	});

	test("idle history slots borrow due recent work and every slot returns to its own class first", async () => {
		process.env.CLIP_CRAWL_SLOTS = "recent:1,backfill:1";
		const queue: CrawlJob[] = Array.from({ length: 6 }, (_, index) => job(`recent-${index}`));
		const kinds: Array<string | undefined> = [];
		claim.mockImplementation(async (options: { kind?: string }) => {
			kinds.push(options.kind);
			return options.kind === "recent" ? (queue.shift() ?? null) : null;
		});
		const dispatcher = startClipCrawlDispatcher({ idleMs: 5 });
		await until(() => dispatcher.stats.completed === 6);
		expect(dispatcher.stats.borrowed).toBeGreaterThan(0);
		expect(kinds).toContain("backfill");
		expect(complete).toHaveBeenCalledTimes(6);
		expect(getClipCrawlDispatcherStats()).toBe(dispatcher.stats);
	});

	test("slots never run more jobs than the shared concurrency cap", async () => {
		process.env.CLIP_CRAWL_SLOTS = "recent:8,backfill:2";
		let count = 0,
			active = 0,
			maximum = 0;
		claim.mockImplementation(async () => (count < 20 ? job(String(count++)) : null));
		syncOwnerClipCache.mockImplementation(async () => {
			active++;
			maximum = Math.max(maximum, active);
			await flush();
			active--;
			return { status: "completed" };
		});
		const dispatcher = startClipCrawlDispatcher({ idleMs: 5 });
		await until(() => dispatcher.stats.completed === 20);
		expect(maximum).toBe(4);
	});

	test("starting twice reuses one loop, and stopping releases every slot", async () => {
		const first = startClipCrawlDispatcher({ idleMs: 5 });
		expect(startClipCrawlDispatcher({ idleMs: 5 })).toBe(first);
		await first.stop();
		expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
		expect(getClipCrawlDispatcherStats()).toBeNull();
	});

	test("stopping from outside ends the running loop and is harmless without one", async () => {
		await expect(stopClipCrawlDispatcher()).resolves.toBeUndefined();
		const dispatcher = startClipCrawlDispatcher({ idleMs: 5 });
		await stopClipCrawlDispatcher();
		expect(dispatcher.stopped()).toBe(true);
		expect(globalThis.__clipCrawlDispatcher).toBeUndefined();
		expect(globalThis.__clipCrawlActiveWorkers).toBe(0);
	});

	test("a claim failure is reported and the slot keeps running", async () => {
		process.env.CLIP_CRAWL_SLOTS = "recent:1,backfill:0";
		claim.mockRejectedValueOnce(new Error("database unavailable")).mockResolvedValueOnce(job("after-outage")).mockResolvedValue(null);
		const dispatcher = startClipCrawlDispatcher({ idleMs: 5 });
		await until(() => dispatcher.stats.completed === 1);
		expect(dispatcher.stats.failures).toBe(1);
	});

	test("a targeted wake with no free worker nudges the dispatcher", async () => {
		process.env.CLIP_CRAWL_SLOTS = "recent:1,backfill:0";
		const dispatcher = startClipCrawlDispatcher({ idleMs: 60_000 });
		await until(() => claim.mock.calls.length >= 2);
		const nudge = jest.spyOn(dispatcher, "nudge");
		globalThis.__clipCrawlActiveWorkers = 4;
		expect(await runClipCrawlerBatch({ creatorId: "creator", maxJobs: 1 })).toBe(0);
		expect(nudge).toHaveBeenCalledTimes(1);
		globalThis.__clipCrawlActiveWorkers = 0;
		// The woken slot claims again long before its 60-second idle sleep would end.
		const before = claim.mock.calls.length;
		dispatcher.nudge();
		await until(() => claim.mock.calls.length > before);
	});
});

test("a slice paused for the Twitch bucket resumes at the reset, not sooner", async () => {
	const history = { ...job("creator"), kind: "backfill" as const };
	claim.mockResolvedValueOnce(history);
	dbQuery.mockResolvedValue({ rows: [{ seeding: true, signed_up_at: new Date(), last_active_at: null }] });
	const resetAt = new Date(Date.now() + 45_000).toISOString();
	syncOwnerClipCache.mockResolvedValue({ status: "completed", backfillComplete: false, retryAt: resetAt });
	await runClipCrawlerBatch({ maxJobs: 1 });
	expect((complete.mock.calls[0][1] as Date).toISOString()).toBe(resetAt);
	expect(retry).not.toHaveBeenCalled();
});

test("claim lag percentiles, Twitch 429s and paused slices are reported per class", async () => {
	globalThis.__clipCrawlLag = undefined;
	const now = Date.now();
	for (const seconds of [1, 2, 3, 4, 100]) claim.mockResolvedValueOnce({ ...job(`lag-${seconds}`), next_run_at: new Date(now - seconds * 1000) });
	await runClipCrawlerBatch({ maxJobs: 5 });
	claim.mockResolvedValueOnce({ ...job("limited"), kind: "backfill" });
	syncOwnerClipCache.mockResolvedValueOnce({ status: "retry", retryAt: new Date(now + 60_000).toISOString() });
	await runClipCrawlerBatch({ maxJobs: 1 });
	claim.mockResolvedValueOnce({ ...job("paused"), kind: "backfill" });
	syncOwnerClipCache.mockResolvedValueOnce({ status: "completed", backfillComplete: false, retryAt: new Date(now + 30_000).toISOString() });
	await runClipCrawlerBatch({ maxJobs: 1 });
	const stats = getClipCrawlLagStats();
	expect(stats.recent).toMatchObject({ samples: 5, twitch429: 0 });
	expect(stats.recent.lagP50Seconds).toBeGreaterThanOrEqual(3);
	expect(stats.recent.lagP50Seconds).toBeLessThan(4);
	expect(stats.recent.lagP95Seconds).toBeGreaterThanOrEqual(100);
	expect(stats.backfill).toMatchObject({ samples: 0, lagP50Seconds: 0, twitch429: 1, rateLimitPauses: 1 });
});
