/** @jest-environment node */
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ dbPool: { query: jest.fn() } }));
import { signalCrawlDemand } from "@/server/clip-crawler/queue";

const connection = (rowCount: number | Error) => ({ query: jest.fn(async () => (rowCount instanceof Error ? Promise.reject(rowCount) : { rows: [], rowCount })) });

test("demand pulls a distant recent scan forward and is throttled per creator for a minute", async () => {
	const db = connection(1);
	const now = 1_000_000;
	expect(await signalCrawlDemand("demand-a", now, db)).toBe(true);
	expect(db.query).toHaveBeenCalledWith(expect.stringContaining("kind='recent'"), ["demand-a", "10 minutes"]);
	expect(await signalCrawlDemand("demand-a", now + 30_000, db)).toBe(false);
	expect(db.query).toHaveBeenCalledTimes(1);
	await signalCrawlDemand("demand-a", now + 61_000, db);
	expect(db.query).toHaveBeenCalledTimes(2);
});

test("a creator already due soon is left alone", async () => {
	expect(await signalCrawlDemand("demand-b", 1_000_000, connection(0))).toBe(false);
});

test("a database failure never breaks the read path", async () => {
	expect(await signalCrawlDemand("demand-c", 1_000_000, connection(new Error("database unavailable")))).toBe(false);
});
