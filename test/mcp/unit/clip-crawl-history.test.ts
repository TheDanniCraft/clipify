/** @jest-environment node */
import { crawlHistory, type HistoryCrawlState } from "@/server/clip-crawler/history";
import type { TwitchClip } from "@/app/lib/types";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-04T00:00:00Z");
const clip = (id: string, createdAt: number, featured = false) => ({ id, created_at: new Date(createdAt).toISOString(), is_featured: featured, view_count: 1 }) as unknown as TwitchClip;

type Request = { start?: string; end?: string; cursor?: string; featured?: boolean };

/** Twitch-like listing: date filter, optional featured filter, ~1,000 cap and 100-result pages. */
function twitch(source: TwitchClip[]) {
	const requests: Request[] = [];
	const fetch = async (request: Request) => {
		requests.push(request);
		const range = source
			.filter((c) => (request.start ? Date.parse(c.created_at) >= Date.parse(request.start) : true) && (request.end ? Date.parse(c.created_at) <= Date.parse(request.end) : true))
			.filter((c) => (request.featured ? (c as TwitchClip & { is_featured?: boolean }).is_featured : true))
			.slice(0, 1000);
		const offset = Number(request.cursor ?? 0);
		const clips = range.slice(offset, offset + 100);
		return { clips, cursor: offset + 100 < range.length ? String(offset + 100) : undefined };
	};
	return { requests, fetch };
}

async function crawlUntilComplete(state: HistoryCrawlState, lowerBound: number, source: TwitchClip[], budget = 25) {
	const provider = twitch(source);
	const stored = new Set<string>();
	let complete = false;
	let maximum = 0;
	for (let run = 0; run < 500 && !complete; run++) {
		const result = await crawlHistory(state, {
			now,
			lowerBound,
			budget,
			fetch: provider.fetch,
			store: async (clips) => {
				clips.forEach((c) => stored.add(c.id));
			},
		});
		maximum = Math.max(maximum, result.requestsUsed);
		complete = result.complete;
	}
	return { complete, stored, requests: provider.requests, maximum };
}

test("a new creator's first slice fetches all-time top clips and featured clips before walking history", async () => {
	const source = [clip("old-top", Date.parse("2018-01-01T00:00:00Z"), true), clip("recent", now - 2 * DAY)];
	const provider = twitch(source);
	const state: HistoryCrawlState = {};
	const stored: string[] = [];
	await crawlHistory(state, { now, lowerBound: Date.parse("2016-05-26T00:00:00Z"), budget: 2, fetch: provider.fetch, store: async (clips) => void stored.push(...clips.map((c) => c.id)) });
	expect(provider.requests).toEqual([
		{ start: undefined, end: undefined, cursor: undefined, featured: undefined },
		{ start: undefined, end: undefined, cursor: undefined, featured: true },
	]);
	expect(stored).toContain("old-top");
	expect(state.firstFetchAt).toBe(new Date(now).toISOString());
	expect(state.backfillComplete).toBeFalsy();
});

test("the first fetch is a preview only and never marks history complete on its own", async () => {
	const state: HistoryCrawlState = {};
	const result = await crawlHistory(state, { now, lowerBound: now - 3 * DAY, budget: 2, fetch: twitch([]).fetch, store: async () => {} });
	expect(result.complete).toBe(false);
	expect(state.backfillComplete).toBeFalsy();
});

test("a sparse ten-year channel completes its whole history in at most 15 requests", async () => {
	const lowerBound = Date.parse("2016-05-26T00:00:00Z");
	const source = Array.from({ length: 300 }, (_, i) => clip(String(i), now - 8 * DAY - i * 11 * DAY));
	const result = await crawlUntilComplete({}, lowerBound, source);
	expect(result.complete).toBe(true);
	expect(result.requests.length).toBeLessThanOrEqual(15);
	expect([...result.stored].filter((id) => /^\d+$/.test(id)).length).toBe(source.filter((c) => Date.parse(c.created_at) < now - 7 * DAY).length);
});

test("dense history beyond Twitch's 1,000 cap is split until every clip is collected", async () => {
	const lowerBound = now - 400 * DAY;
	// 4,000 clips in one month plus a quiet rest of the year.
	const source = [...Array.from({ length: 4000 }, (_, i) => clip(`dense-${i}`, now - 30 * DAY - i * 10 * 60 * 1000)), ...Array.from({ length: 50 }, (_, i) => clip(`quiet-${i}`, now - 100 * DAY - i * DAY))];
	const result = await crawlUntilComplete({}, lowerBound, source);
	expect(result.complete).toBe(true);
	expect(result.stored.size).toBe(source.length);
	expect(result.maximum).toBeLessThanOrEqual(25);
});

test("a window that stays saturated at the one-minute minimum is recorded and skipped instead of retried forever", async () => {
	const lowerBound = now - 30 * DAY;
	const burstAt = now - 10 * DAY;
	const source = Array.from({ length: 1200 }, (_, i) => clip(`burst-${i}`, burstAt + (i % 60) * 10));
	const state: HistoryCrawlState = {};
	const result = await crawlUntilComplete(state, lowerBound, source);
	expect(result.complete).toBe(true);
	expect(state.backfillSaturated?.length).toBeGreaterThanOrEqual(1);
	const saturated = state.backfillSaturated![0];
	expect(Date.parse(saturated.end) - Date.parse(saturated.start)).toBeLessThanOrEqual(60_000);
});

test("history starts below the recent scan and respects the configured maximum window", async () => {
	const provider = twitch([]);
	const state: HistoryCrawlState = { firstFetchAt: new Date(now).toISOString() };
	await crawlHistory(state, { now, lowerBound: now - 1000 * DAY, budget: 1, maxWindowMs: 30 * DAY, fetch: provider.fetch, store: async () => {} });
	expect(provider.requests[0]).toEqual({ start: new Date(now - 37 * DAY).toISOString(), end: new Date(now - 7 * DAY).toISOString(), cursor: undefined });
});

test("a failed cache write keeps the provider cursor and window unchanged", async () => {
	const state: HistoryCrawlState = { firstFetchAt: new Date(now).toISOString(), backfillWindowEnd: new Date(now - 50 * DAY).toISOString(), backfillWindowSizeMs: 10 * DAY, backfillCursor: "100", backfillWindowPages: 1 };
	const before = { ...state };
	await expect(
		crawlHistory(state, {
			now,
			lowerBound: now - 400 * DAY,
			budget: 5,
			fetch: async () => ({ clips: [clip("x", now - 55 * DAY)], cursor: "200" }),
			store: async () => {
				throw new Error("Database unavailable");
			},
		}),
	).rejects.toThrow("Database unavailable");
	expect(state).toEqual(before);
});

test("a cursor from the old crawler without window context is discarded", async () => {
	const provider = twitch([]);
	const state: HistoryCrawlState = { firstFetchAt: new Date(now).toISOString(), backfillCursor: "stale" };
	await crawlHistory(state, { now, lowerBound: now - 400 * DAY, budget: 1, fetch: provider.fetch, store: async () => {} });
	expect(provider.requests[0].cursor).toBeUndefined();
});

test("stored windows larger than the maximum are clamped", async () => {
	const provider = twitch([]);
	const state: HistoryCrawlState = { firstFetchAt: new Date(now).toISOString(), backfillWindowEnd: new Date(now - 10 * DAY).toISOString(), backfillWindowSizeMs: 5000 * DAY };
	await crawlHistory(state, { now, lowerBound: now - 4000 * DAY, budget: 1, fetch: provider.fetch, store: async () => {} });
	expect(Date.parse(provider.requests[0].end!) - Date.parse(provider.requests[0].start!)).toBe(365 * DAY);
});

test("a history slice stops when asked, including during the first top-clip fetch", async () => {
	const provider = twitch([clip("a", now - 30 * DAY)]);
	const state: HistoryCrawlState = {};
	const store = async () => {};
	expect(await crawlHistory(state, { now, lowerBound: now - 400 * DAY, budget: 25, fetch: provider.fetch, store, shouldStop: () => provider.requests.length >= 1 })).toEqual({ requestsUsed: 1, complete: false });
	expect(state.firstFetchAt).toBeUndefined();
	expect(await crawlHistory(state, { now, lowerBound: now - 400 * DAY, budget: 25, fetch: provider.fetch, store, shouldStop: () => provider.requests.length >= 4 })).toMatchObject({ requestsUsed: 3, complete: false });
	expect(state.firstFetchAt).toBeDefined();
	expect(state.backfillWindowEnd).toBeDefined();
});
