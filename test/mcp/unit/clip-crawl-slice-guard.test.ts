/** @jest-environment node */
import { createClipSliceGuard } from "@/server/clip-crawler/slice-guard";

test("a slice stops at its deadline", () => {
	const guard = createClipSliceGuard(Date.now() - 31_000);
	expect(guard.shouldStop()).toBe(true);
	expect(guard.pauseUntil()).toBeUndefined();
});

test("a healthy or unknown rate-limit bucket keeps the slice going", () => {
	const guard = createClipSliceGuard();
	guard.observe(undefined);
	guard.observe({ "ratelimit-limit": "800", "ratelimit-remaining": "500" });
	expect(guard.shouldStop()).toBe(false);
});

test("a low bucket pauses until Twitch's reset, or a minute when no reset is sent", () => {
	const withReset = createClipSliceGuard();
	withReset.observe({ "ratelimit-limit": ["800"], "ratelimit-remaining": "79", "ratelimit-reset": "2000000000" });
	expect(withReset.shouldStop()).toBe(true);
	expect(withReset.pauseUntil()).toBe(new Date(2_000_000_000_000).toISOString());
	const withoutReset = createClipSliceGuard();
	const before = Date.now();
	withoutReset.observe({ "ratelimit-limit": "800", "ratelimit-remaining": "0" });
	expect(Date.parse(withoutReset.pauseUntil()!)).toBeGreaterThanOrEqual(before + 60_000);
});
