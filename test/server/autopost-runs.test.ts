jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ db: {} }));
jest.mock("@/server/autopost/render", () => ({ AutopostError: class extends Error {}, renderAutopostClip: jest.fn() }));
jest.mock("@/server/autopost/publishers", () => ({ publishAutopost: jest.fn() }));
jest.mock("@lib/entitlements", () => ({ resolveUserEntitlements: jest.fn() }));
import { nextYouTubeQuotaReset, planDestinations, retryDelayMs, parseAutopostSettings } from "@/server/autopost/runs";
import { defaultAutopostSettings } from "@lib/autopost";

const destination = (id: string, minutes: number) => ({ id, createdAt: new Date(Date.UTC(2026, 11, 1, 0, minutes)) });

it("limits free plans to the oldest destination and one clip", () => {
	const settings = { ...defaultAutopostSettings(), maxClipsPerStream: 5 };
	expect(planDestinations([destination("b", 2), destination("a", 1)], false, settings)).toEqual({ destinations: [destination("a", 1)], maxClips: 1 });
	expect(planDestinations([destination("b", 2), destination("a", 1)], true, settings).destinations.map((row) => row.id)).toEqual(["a", "b"]);
	expect(planDestinations([destination("b", 2)], true, settings).maxClips).toBe(5);
});

it("waits longer for quota and rate limits than for ordinary failures", () => {
	expect(retryDelayMs("youtube_quota", 0, Date.UTC(2026, 11, 22, 7))).toBe(3600_000 + 5 * 60_000);
	expect(retryDelayMs("youtube_channel_limit", 0)).toBe(6 * 3600_000);
	expect(retryDelayMs("tiktok_rate_limited", 0)).toBe(15 * 60_000);
	expect(retryDelayMs("provider_unavailable", 0)).toBe(60_000);
	expect(retryDelayMs("provider_unavailable", 20)).toBe(3600_000);
});

it("falls back to defaults for stored settings that no longer parse", () => {
	expect(parseAutopostSettings({ surprise: true })).toEqual(defaultAutopostSettings());
	expect(parseAutopostSettings({ maxClipsPerStream: 4 }).maxClipsPerStream).toBe(4);
});

it.each([
	["2026-12-22T07:59:00Z", "2026-12-22T08:00:00Z"],
	["2026-12-22T08:00:00Z", "2026-12-23T08:00:00Z"],
	["2026-07-01T12:00:00Z", "2026-07-02T07:00:00Z"],
	["2026-03-08T09:00:00Z", "2026-03-09T07:00:00Z"],
])("finds YouTube's quota reset after %s", (now, reset) => {
	expect(new Date(nextYouTubeQuotaReset(Date.parse(now))).toISOString()).toBe(new Date(reset).toISOString());
});
