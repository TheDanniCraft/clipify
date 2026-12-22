/** @jest-environment node */
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ dbPool: { query: jest.fn(), connect: jest.fn() } }));
import { liveStatusFor, nextLiveState, type CrawlLiveState } from "@/server/clip-crawler/live-signals";

const now = Date.parse("2026-12-04T12:00:00Z");
const MINUTE = 60_000;
const observed = (live: Record<string, { startedAt?: string; gameId?: string }>, known: string[]) => ({ live: new Map(Object.entries(live)), known: new Set(known) });

test("creators who start or stop streaming are reported as transitions", () => {
	const previous: CrawlLiveState = { updatedAt: new Date(now - MINUTE).toISOString(), live: { a: {}, b: {} }, endedAt: {} };
	const next = nextLiveState(previous, observed({ b: {}, c: { gameId: "1" } }, ["a", "b", "c"]), now);
	expect(next.wentLive).toEqual(["c"]);
	expect(next.wentOffline).toEqual(["a"]);
	expect(next.state.live).toEqual({ b: {}, c: { gameId: "1" } });
	expect(next.state.endedAt).toEqual({ a: new Date(now).toISOString() });
});

test("a creator the poll could not check keeps their previous status", () => {
	const previous: CrawlLiveState = { updatedAt: new Date(now - MINUTE).toISOString(), live: { a: { gameId: "9" } }, endedAt: {} };
	const next = nextLiveState(previous, observed({}, ["b"]), now);
	expect(next.wentOffline).toEqual([]);
	expect(next.state.live).toEqual({ a: { gameId: "9" } });
});

test("stream ends are remembered for two hours and cleared when the creator returns", () => {
	const previous: CrawlLiveState = { updatedAt: new Date(now - MINUTE).toISOString(), live: {}, endedAt: { old: new Date(now - 3 * 60 * MINUTE).toISOString(), back: new Date(now - 5 * MINUTE).toISOString(), recent: new Date(now - 5 * MINUTE).toISOString() } };
	const next = nextLiveState(previous, observed({ back: {} }, ["old", "back", "recent"]), now);
	expect(Object.keys(next.state.endedAt)).toEqual(["recent"]);
	expect(next.wentLive).toEqual(["back"]);
});

test("a reconnect between two polls keeps the original stream start", () => {
	const start = new Date(now - 60 * MINUTE).toISOString();
	const previous: CrawlLiveState = { updatedAt: new Date(now - MINUTE).toISOString(), live: { a: { startedAt: start } }, endedAt: {} };
	expect(nextLiveState(previous, observed({ a: { startedAt: new Date(now).toISOString(), gameId: "2" } }, ["a"]), now).state.live.a).toEqual({ startedAt: start, gameId: "2" });
	const stale: CrawlLiveState = { ...previous, live: { a: { startedAt: new Date(now - 49 * 60 * MINUTE).toISOString() } } };
	expect(nextLiveState(stale, observed({ a: { startedAt: start } }, ["a"]), now).state.live.a).toEqual({ startedAt: start });
});

test("the first observation reports everyone live as newly live", () => {
	expect(nextLiveState(null, observed({ a: {} }, ["a", "b"]), now).wentLive).toEqual(["a"]);
});

test("live status reads live, recently ended, offline and stale states", () => {
	const state: CrawlLiveState = { updatedAt: new Date(now - MINUTE).toISOString(), live: { a: { gameId: "7" } }, endedAt: { b: new Date(now - 4 * MINUTE).toISOString() } };
	expect(liveStatusFor(state, "a", now)).toEqual({ state: "live", gameId: "7" });
	expect(liveStatusFor(state, "b", now)).toEqual({ state: "offline", endedAt: now - 4 * MINUTE });
	expect(liveStatusFor(state, "c", now)).toEqual({ state: "offline" });
	expect(liveStatusFor(state, "a", now + 10 * MINUTE)).toEqual({ state: "unknown" });
	expect(liveStatusFor(null, "a", now)).toEqual({ state: "unknown" });
});
