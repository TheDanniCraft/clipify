/** @jest-environment node */
const runClipCrawlerBatch = jest.fn();
jest.mock("server-only", () => ({}));
jest.mock("@/db/request-scope", () => ({ withoutDatabaseRequest: (work: () => Promise<unknown>) => work() }));
jest.mock("@/db/client", () => ({ dbPool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock("@/app/actions/database", () => ({ getTwitchCache: jest.fn() }));
jest.mock("@/app/actions/twitch", () => ({ getCreatorSyncProgress: jest.fn(), logTwitchError: jest.fn() }));
jest.mock("@/server/clip-cache-read", () => ({ readCachedClipsByOwner: jest.fn() }));
jest.mock("@/server/clip-crawler/transaction", () => ({ crawlTransactionConnection: jest.fn() }));
jest.mock("@/server/clip-crawler/queue", () => ({ enqueueManualClipCrawl: jest.fn() }));
jest.mock("@/server/clip-crawler/worker", () => ({ runClipCrawlerBatch: (...args: unknown[]) => runClipCrawlerBatch(...args) }));
import { drainClipRefreshes, wakeNewCreatorCrawl } from "@/server/clip-cache";

beforeEach(() => runClipCrawlerBatch.mockReset());

test("a new creator's wake runs a history slice, then the recent week, then continues history until nothing is due", async () => {
	const claims = [1, 1, 1, 1, 0];
	runClipCrawlerBatch.mockImplementation(async () => claims.shift() ?? 0);
	wakeNewCreatorCrawl("new-creator");
	await drainClipRefreshes();
	expect(runClipCrawlerBatch.mock.calls.map(([options]) => options.kind)).toEqual(["backfill", "recent", "backfill", "backfill", "backfill"]);
	expect(runClipCrawlerBatch.mock.calls.every(([options]) => options.creatorId === "new-creator" && options.maxJobs === 1)).toBe(true);
});

test("history continuation is bounded so one signup cannot hold a worker indefinitely", async () => {
	runClipCrawlerBatch.mockResolvedValue(1);
	wakeNewCreatorCrawl("dense-creator");
	await drainClipRefreshes();
	expect(runClipCrawlerBatch).toHaveBeenCalledTimes(22);
});

test("a failed wake is logged and leaves the queued jobs for the scheduler", async () => {
	runClipCrawlerBatch.mockRejectedValue(new Error("database unavailable"));
	wakeNewCreatorCrawl("creator");
	await expect(drainClipRefreshes()).resolves.toBeUndefined();
	const { logTwitchError } = jest.requireMock("@/app/actions/twitch");
	expect(logTwitchError).toHaveBeenCalledWith("wakeNewCreatorCrawl", expect.any(Error));
});
