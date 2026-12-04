/** @jest-environment node */
import { nextCrawlAt, recentScanDelay, type CadenceInput } from "@/server/clip-crawler/cadence";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const now = Date.parse("2026-12-04T12:00:00Z");
const base: CadenceInput = { kind: "recent", now, backfillComplete: true, recentPending: false, seeding: false, live: { state: "offline" }, idleStreak: 0, random: () => 0.5 };
const recent = (patch: Partial<CadenceInput>) => recentScanDelay({ ...base, ...patch });

test.each([
	["live creators scan every 90 seconds", { live: { state: "live" as const } }, 90_000],
	["an unfinished scan continues within a minute", { recentPending: true }, MINUTE],
	["overlay activity today means 10 minutes", { lastActiveAt: now - HOUR }, 10 * MINUTE],
	["a signup today means 10 minutes", { signedUpAt: now - HOUR }, 10 * MINUTE],
	["overlay use this month means 15 minutes", { lastActiveAt: now - 10 * DAY }, 15 * MINUTE],
	["dormant creators start at 30 minutes", { lastActiveAt: now - 90 * DAY }, 30 * MINUTE],
	["dormant creators back off after idle scans", { idleStreak: 3 }, 4 * HOUR],
	["dormant backoff stops at a day", { idleStreak: 40 }, DAY],
	["an unknown live state never backs off past 15 minutes", { idleStreak: 10, live: { state: "unknown" as const } }, 15 * MINUTE],
])("%s", (_name, patch, expected) => {
	expect(recent(patch)).toBe(expected);
});

test("intervals carry up to 15% jitter in both directions", () => {
	expect(recent({ lastActiveAt: now - HOUR, random: () => 0 })).toBe(8.5 * MINUTE);
	expect(recent({ lastActiveAt: now - HOUR, random: () => 1 })).toBe(11.5 * MINUTE);
});

test("a stream that just ended is rescanned at +10 and +30 minutes, then follows its tier", () => {
	const endedAt = now - 2 * MINUTE;
	expect(recent({ idleStreak: 5, live: { state: "offline", endedAt } })).toBe(8 * MINUTE);
	expect(recent({ idleStreak: 5, live: { state: "offline", endedAt: now - 15 * MINUTE } })).toBe(15 * MINUTE);
	expect(recent({ idleStreak: 0, live: { state: "offline", endedAt: now - 45 * MINUTE } })).toBe(30 * MINUTE);
});

test("history jobs retire when complete, continue at once while seeding, otherwise follow activity", () => {
	expect(nextCrawlAt({ ...base, kind: "backfill", backfillComplete: true })).toBeNull();
	expect(nextCrawlAt({ ...base, kind: "backfill", backfillComplete: false, seeding: true })?.getTime()).toBe(now);
	expect(nextCrawlAt({ ...base, kind: "backfill", backfillComplete: false, lastActiveAt: now - HOUR })?.getTime()).toBe(now + MINUTE);
	expect(nextCrawlAt({ ...base, kind: "backfill", backfillComplete: false })?.getTime()).toBe(now + 5 * MINUTE);
});

test("recent jobs are never retired", () => {
	expect(nextCrawlAt({ ...base, idleStreak: 100 })?.getTime()).toBe(now + DAY);
});
