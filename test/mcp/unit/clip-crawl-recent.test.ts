/** @jest-environment node */
import { crawlRecentClips, type RecentCrawlState } from "@/server/clip-crawler/recent";
import type { TwitchClip } from "@/app/lib/types";
const now = Date.parse("2026-10-12T00:00:00Z");
const clip = (id: string, createdAt: number) => ({ id, created_at: new Date(createdAt).toISOString() }) as TwitchClip;
test("bounded jobs resume the same query cursor instead of starting over", async () => {
	const state: RecentCrawlState = {};
	const ranges: Array<string[]> = [];
	const fetch = jest.fn(async (start: string, end: string, cursor?: string) => {
		ranges.push([start, end]);
		return { clips: [clip("one", now - 1000)], cursor: cursor ? undefined : "next" };
	});
	const store = jest.fn(async () => {});
	expect(await crawlRecentClips(state, { now, budget: 1, force: false, fetch, store })).toMatchObject({ pending: true, requestsUsed: 1 });
	expect(state.lastIncrementalSyncAt).toBeUndefined();
	expect(await crawlRecentClips(state, { now: now + 10000, budget: 1, force: false, fetch, store })).toMatchObject({ pending: false, requestsUsed: 1 });
	expect(fetch.mock.calls[1][2]).toBe("next");
	expect(ranges[1]).toEqual(ranges[0]);
	expect(state.lastIncrementalSyncAt).toBe(new Date(now).toISOString());
});
test("a failed cache write cannot advance the provider cursor", async () => {
	const state: RecentCrawlState = {};
	await expect(
		crawlRecentClips(state, {
			now,
			budget: 1,
			force: false,
			fetch: async () => ({ clips: [clip("one", now)], cursor: "next" }),
			store: async () => {
				throw new Error("Database unavailable");
			},
		}),
	).rejects.toThrow("Database unavailable");
	expect(state.recentCursor).toBeUndefined();
	expect(state.lastIncrementalSyncAt).toBeUndefined();
});
test("adaptive windows collect beyond Twitch's 1000-result cap across bounded jobs", async () => {
	const source = Array.from({ length: 1500 }, (_, i) => clip(String(i), now - (i + 1) * 300000));
	const stored = new Set<string>();
	const state: RecentCrawlState = {};
	let maximumRequests = 0;
	const fetch = async (start: string, end: string, cursor?: string) => {
		const range = source.filter((c) => Date.parse(c.created_at) >= Date.parse(start) && Date.parse(c.created_at) <= Date.parse(end)).slice(0, 1000);
		const offset = Number(cursor ?? 0),
			clips = range.slice(offset, offset + 100);
		return { clips, cursor: offset + 100 < range.length ? String(offset + 100) : undefined };
	};
	let completed = false;
	for (let i = 0; i < 100 && !completed; i++) {
		const result = await crawlRecentClips(state, {
			now,
			budget: 5,
			force: false,
			fetch,
			store: async (clips) => {
				clips.forEach((c) => stored.add(c.id));
			},
		});
		maximumRequests = Math.max(maximumRequests, result.requestsUsed);
		completed = !result.pending;
	}
	expect(completed).toBe(true);
	expect(maximumRequests).toBeLessThanOrEqual(5);
	expect(stored.size).toBe(1500);
});
test("manual refresh restarts only recent scanning, not historical progress", async () => {
	const state: RecentCrawlState & { backfillWindowEnd: string } = { recentScanEnd: new Date(now - 10000).toISOString(), recentCursor: "old", backfillWindowEnd: "2020-01-01T00:00:00Z" };
	const fetch = jest.fn(async () => ({ clips: [], cursor: undefined }));
	await crawlRecentClips(state, { now, budget: 1, force: true, fetch, store: async () => {} });
	expect(fetch.mock.calls[0]).toHaveLength(3);
	expect(state.backfillWindowEnd).toBe("2020-01-01T00:00:00Z");
	expect(state.lastIncrementalSyncAt).toBe(new Date(now).toISOString());
});
test("a completed scan resets the idle streak only when it finds a clip newer than any seen before", async () => {
	const state: RecentCrawlState = { newestClipAt: new Date(now - 60_000).toISOString(), recentIdleStreak: 4 };
	const scan = (clips: TwitchClip[], at: number) => crawlRecentClips(state, { now: at, budget: 5, force: false, fetch: async () => ({ clips, cursor: undefined }), store: async () => {} });
	await scan([clip("old", now - 120_000)], now);
	expect(state.recentIdleStreak).toBe(5);
	await scan([clip("new", now - 1000)], now + 1);
	expect(state.recentIdleStreak).toBe(0);
	expect(state.newestClipAt).toBe(new Date(now - 1000).toISOString());
	await scan([clip("new", now - 1000)], now + 2);
	expect(state.recentIdleStreak).toBe(1);
});
test("newness accumulates across bounded jobs of one scan", async () => {
	const state: RecentCrawlState = { newestClipAt: new Date(now - 60_000).toISOString(), recentIdleStreak: 2 };
	const pages = [
		{ clips: [clip("fresh", now - 1000)], cursor: "next" },
		{ clips: [clip("older", now - 100_000)], cursor: undefined },
	];
	const fetch = async () => pages.shift()!;
	expect((await crawlRecentClips(state, { now, budget: 1, force: false, fetch, store: async () => {} })).pending).toBe(true);
	expect(state.recentIdleStreak).toBe(2);
	await crawlRecentClips(state, { now: now + 1, budget: 1, force: false, fetch, store: async () => {} });
	expect(state.recentIdleStreak).toBe(0);
});
test("Twitch timestamps without milliseconds compare by time, not text", async () => {
	const state: RecentCrawlState = { newestClipAt: "2026-10-11T23:59:00.000Z", recentIdleStreak: 1 };
	const twitchClip = { id: "t", created_at: "2026-10-11T23:58:00Z" } as TwitchClip;
	await crawlRecentClips(state, { now, budget: 5, force: false, fetch: async () => ({ clips: [twitchClip], cursor: undefined }), store: async () => {} });
	expect(state.recentIdleStreak).toBe(2);
	expect(state.newestClipAt).toBe("2026-10-11T23:59:00.000Z");
});

test("a slice stops before its budget when asked and resumes from the saved cursor", async () => {
	const state: RecentCrawlState = {};
	const fetch = jest.fn(async () => ({ clips: [clip("one", now - 1000)], cursor: "next" }));
	let calls = 0;
	const result = await crawlRecentClips(state, { now, budget: 10, force: false, fetch, store: async () => {}, shouldStop: () => ++calls > 2 });
	expect(result).toEqual({ pending: true, requestsUsed: 2 });
	expect(state.recentCursor).toBe("next");
});

const DAY = 24 * 60 * 60 * 1000;
async function scanRanges(state: RecentCrawlState, options: { force?: boolean; budget?: number } = {}) {
	const ranges: Array<[number, number]> = [];
	const result = await crawlRecentClips(state, {
		now,
		budget: options.budget ?? 50,
		force: options.force ?? false,
		fetch: async (start, end) => {
			ranges.push([Date.parse(start), Date.parse(end)]);
			return { clips: [], cursor: undefined };
		},
		store: async () => {},
	});
	return { result, newest: ranges[0]?.[1], oldest: ranges.at(-1)?.[0], contiguous: ranges.every(([, end], index) => index === 0 || end === ranges[index - 1][0]) };
}
test.each([false, true])("a scan after a long pause covers everything since the last completed scan (force %s)", async (force) => {
	const state: RecentCrawlState = { lastIncrementalSyncAt: new Date(now - 60 * DAY).toISOString() };
	const scan = await scanRanges(state, { force });
	expect(scan).toMatchObject({ result: { pending: false }, newest: now, oldest: now - 61 * DAY, contiguous: true });
	expect(state.lastIncrementalSyncAt).toBe(new Date(now).toISOString());
});
test("a long catch-up resumes across bounded jobs without losing its start", async () => {
	const state: RecentCrawlState = { lastIncrementalSyncAt: new Date(now - 60 * DAY).toISOString() };
	const first = await scanRanges(state, { budget: 3 });
	expect(first.result.pending).toBe(true);
	expect(state.lastIncrementalSyncAt).toBe(new Date(now - 60 * DAY).toISOString());
	const rest = await scanRanges(JSON.parse(JSON.stringify(state)));
	expect(rest).toMatchObject({ result: { pending: false }, newest: first.oldest, oldest: now - 61 * DAY });
});
test.each([undefined, "not a date", new Date(now - DAY).toISOString()])("an ordinary scan still covers one week (last scan %s)", async (lastIncrementalSyncAt) => {
	expect(await scanRanges({ lastIncrementalSyncAt })).toMatchObject({ newest: now, oldest: now - 7 * DAY });
});
