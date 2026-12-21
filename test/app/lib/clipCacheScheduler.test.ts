/** @jest-environment node */
export {};
const seedClipCrawlJobs = jest.fn();
const dispatcherStats = { completed: 0 };
const startClipCrawlDispatcher = jest.fn();
const stopClipCrawlDispatcher = jest.fn();
const shouldRunBackgroundJob = jest.fn();
const captureCheckIn = jest.fn((..._args: unknown[]) => "check-in");
const operationalCount = jest.fn();
jest.mock("@/server/clip-crawler/queue", () => ({ seedClipCrawlJobs: (...args: unknown[]) => seedClipCrawlJobs(...args) }));
jest.mock("@/server/clip-crawler/worker", () => ({ clipCrawlBatchSize: 50, startClipCrawlDispatcher: (...args: unknown[]) => startClipCrawlDispatcher(...args), stopClipCrawlDispatcher: (...args: unknown[]) => stopClipCrawlDispatcher(...args), getClipCrawlDispatcherStats: () => ({ completed: dispatcherStats.completed }), getClipCrawlLagStats: () => ({ recent: { lagP95Seconds: 4 } }) }));
jest.mock("@sentry/nextjs", () => ({ captureCheckIn: (...args: unknown[]) => captureCheckIn(...args), logger: { info: jest.fn(), error: jest.fn() } }));
const captureUnexpectedError = jest.fn();
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => captureUnexpectedError(...args) }));
jest.mock("@/server/ha/primary", () => ({ shouldRunBackgroundJob: (...args: unknown[]) => shouldRunBackgroundJob(...args) }));
jest.mock("@lib/operationalHealth", () => ({ getOperationalEnvironment: () => (process.env.IS_PREVIEW === "true" ? "preview" : "production"), operationalCount: (...args: unknown[]) => operationalCount(...args), operationalDuration: jest.fn(), operationalGauge: jest.fn() }));
const environment = process.env;
function reset() {
	if (globalThis.__clipCacheSchedulerTimer) clearInterval(globalThis.__clipCacheSchedulerTimer);
	delete globalThis.__clipCacheSchedulerStarted;
	delete globalThis.__clipCacheSchedulerTimer;
	delete globalThis.__clipCacheSchedulerRunning;
	delete globalThis.__clipCacheSchedulerStats;
	delete globalThis.__clipCacheSchedulerCompleted;
}
beforeEach(() => {
	jest.clearAllMocks();
	reset();
	process.env = { ...environment, NODE_ENV: "production" };
	delete process.env.NEXT_PHASE;
	delete process.env.IS_PREVIEW;
	seedClipCrawlJobs.mockResolvedValue(4);
	dispatcherStats.completed = 2;
	startClipCrawlDispatcher.mockImplementation(() => ({ stats: dispatcherStats }));
	stopClipCrawlDispatcher.mockResolvedValue(undefined);
	shouldRunBackgroundJob.mockResolvedValue(true);
});
afterEach(() => {
	reset();
	process.env = environment;
});
async function load() {
	jest.resetModules();
	return import("@/app/lib/clipCacheScheduler");
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
test.each(["test", "build"])("does not crawl during %s", async (mode) => {
	if (mode === "test") process.env = { ...process.env, NODE_ENV: "test" };
	else process.env.NEXT_PHASE = "phase-production-build";
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(seedClipCrawlJobs).not.toHaveBeenCalled();
	expect(startClipCrawlDispatcher).not.toHaveBeenCalled();
	expect(scheduler.getClipCacheSchedulerStats()).toMatchObject({ startedAt: null, classes: { recent: { lagP95Seconds: 4 } } });
});
test("seeds durable jobs, starts the dispatcher and records jobs finished since the last tick", async () => {
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(seedClipCrawlJobs).toHaveBeenCalledTimes(1);
	expect(startClipCrawlDispatcher).toHaveBeenCalledTimes(1);
	expect(scheduler.getClipCacheSchedulerStats()).toMatchObject({ batchSize: 50, totalRuns: 1, lastRunOwnerCount: 2, totalFailures: 0, dispatcher: { completed: 2 }, classes: { recent: { lagP95Seconds: 4 } } });
	expect(captureCheckIn).toHaveBeenCalledWith(expect.objectContaining({ status: "ok" }));
});
test("preview runs do not create production Sentry monitor check-ins", async () => {
	process.env.IS_PREVIEW = "true";
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(startClipCrawlDispatcher).toHaveBeenCalled();
	expect(captureCheckIn).not.toHaveBeenCalled();
});
test("a failed queue run clears the running guard and reports failure", async () => {
	seedClipCrawlJobs.mockRejectedValue(new Error("Database unavailable"));
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(globalThis.__clipCacheSchedulerRunning).toBe(false);
	expect(scheduler.getClipCacheSchedulerStats()).toMatchObject({ totalFailures: 1, lastError: "Database unavailable" });
	expect(operationalCount).toHaveBeenCalledWith("clipify.clip_cache.scheduler.runs", 1, { status: "failed" });
});
test("starting twice does not create two scheduler loops", async () => {
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(startClipCrawlDispatcher).toHaveBeenCalledTimes(1);
});
test("interval ticks do not overlap a still-running seed pass", async () => {
	let finish!: (count: number) => void;
	seedClipCrawlJobs.mockImplementation(
		() =>
			new Promise<number>((resolve) => {
				finish = resolve;
			}),
	);
	let tick!: () => void;
	const timer = jest.spyOn(global, "setInterval").mockImplementation((handler: unknown) => {
		tick = handler as () => void;
		return { unref: () => {} } as ReturnType<typeof setInterval>;
	});
	try {
		const scheduler = await load();
		scheduler.startClipCacheScheduler();
		await flush();
		tick();
		await flush();
		expect(seedClipCrawlJobs).toHaveBeenCalledTimes(1);
		finish(1);
		await flush();
		dispatcherStats.completed = 7;
		tick();
		await flush();
		expect(seedClipCrawlJobs).toHaveBeenCalledTimes(2);
		finish(1);
		await flush();
		expect(scheduler.getClipCacheSchedulerStats().lastRunOwnerCount).toBe(5);
	} finally {
		delete globalThis.__clipCacheSchedulerTimer;
		timer.mockRestore();
	}
});
test("a node whose database is not the primary stops crawling and reports nothing", async () => {
	shouldRunBackgroundJob.mockResolvedValue(false);
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(shouldRunBackgroundJob).toHaveBeenCalledWith("clip-cache-scheduler");
	expect(stopClipCrawlDispatcher).toHaveBeenCalledTimes(1);
	expect(seedClipCrawlJobs).not.toHaveBeenCalled();
	expect(startClipCrawlDispatcher).not.toHaveBeenCalled();
	expect(captureCheckIn).not.toHaveBeenCalled();
	expect(operationalCount).not.toHaveBeenCalled();
	expect(globalThis.__clipCacheSchedulerRunning).toBe(false);
	expect(scheduler.getClipCacheSchedulerStats()).toMatchObject({ totalRuns: 0, totalFailures: 0 });
});
test("a failed dispatcher stop is reported and the next tick can run", async () => {
	shouldRunBackgroundJob.mockResolvedValue(false);
	stopClipCrawlDispatcher.mockRejectedValue(new Error("stop failed"));
	const scheduler = await load();
	scheduler.startClipCacheScheduler();
	await flush();
	expect(captureUnexpectedError).toHaveBeenCalledWith(expect.any(Error), "clip-cache-scheduler", "stop-dispatcher");
	expect(globalThis.__clipCacheSchedulerRunning).toBe(false);
});
test("a promoted node resumes seeding and restarts the dispatcher on its next tick", async () => {
	shouldRunBackgroundJob.mockResolvedValueOnce(false).mockResolvedValue(true);
	let tick!: () => void;
	const timer = jest.spyOn(global, "setInterval").mockImplementation((handler: unknown) => {
		tick = handler as () => void;
		return { unref: () => {} } as ReturnType<typeof setInterval>;
	});
	try {
		const scheduler = await load();
		scheduler.startClipCacheScheduler();
		await flush();
		expect(startClipCrawlDispatcher).not.toHaveBeenCalled();
		tick();
		await flush();
		expect(seedClipCrawlJobs).toHaveBeenCalledTimes(1);
		expect(startClipCrawlDispatcher).toHaveBeenCalledTimes(1);
	} finally {
		delete globalThis.__clipCacheSchedulerTimer;
		timer.mockRestore();
	}
});
