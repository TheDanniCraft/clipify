/** @jest-environment node */

import { Plan } from "@types";
import type { CommunitySnapshot } from "@/app/lib/community-types";

const getActiveOverlayOwnerIds = jest.fn();

const selectExecute = jest.fn();
const insertExecute = jest.fn();
const lockQuery = jest.fn();
const lockRelease = jest.fn();
const getAppAccessToken = jest.fn();
const getUsersDetailsBulk = jest.fn();
const resolveUserEntitlementsForUsers = jest.fn();

const queryBuilder = {
	from: jest.fn(),
	where: jest.fn(),
	limit: jest.fn(),
	groupBy: jest.fn(),
	innerJoin: jest.fn(),
	leftJoin: jest.fn(),
	execute: (...args: unknown[]) => selectExecute(...args),
};

queryBuilder.from.mockImplementation(() => queryBuilder);
queryBuilder.where.mockImplementation(() => queryBuilder);
queryBuilder.limit.mockImplementation(() => queryBuilder);
queryBuilder.groupBy.mockImplementation(() => queryBuilder);
queryBuilder.innerJoin.mockImplementation(() => queryBuilder);
queryBuilder.leftJoin.mockImplementation(() => queryBuilder);

const insertBuilder: any = {
	values: jest.fn(() => insertBuilder),
	onConflictDoUpdate: jest.fn(() => insertBuilder),
	execute: () => insertExecute(),
};

const db = {
	select: jest.fn(() => queryBuilder),
	insert: jest.fn(() => insertBuilder),
	delete: jest.fn(),
	execute: jest.fn(),
	transaction: jest.fn(),
};

jest.mock("@/db/client", () => ({
	db,
	dbPool: {
		connect: () => ({
			query: (...args: unknown[]) => lockQuery(...args),
			release: lockRelease,
		}),
	},
}));

jest.mock("@actions/twitch", () => ({
	getAppAccessToken: (...args: unknown[]) => getAppAccessToken(...args),
	getUsersDetailsBulk: (...args: unknown[]) => getUsersDetailsBulk(...args),
}));

jest.mock("@lib/entitlements", () => ({
	resolveUserEntitlementsForUsers: (...args: unknown[]) => resolveUserEntitlementsForUsers(...args),
}));

const recordLiveObservation = jest.fn().mockResolvedValue(undefined);
jest.mock("@/server/clip-crawler/live-signals", () => ({ recordLiveObservation: (...args: unknown[]) => recordLiveObservation(...args) }));

jest.mock("@store/overlaySubscribers", () => ({
	getActiveOverlayOwnerIds: (...args: unknown[]) => getActiveOverlayOwnerIds(...args),
}));

async function loadCommunity() {
	jest.resetModules();
	return import("@/app/lib/community");
}

describe("lib/community", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		selectExecute.mockReset();
		getActiveOverlayOwnerIds.mockReturnValue(new Set());
		getAppAccessToken.mockResolvedValue(null);
		getUsersDetailsBulk.mockResolvedValue([]);
		resolveUserEntitlementsForUsers.mockResolvedValue(new Map());
		lockQuery.mockResolvedValueOnce({ rows: [{ locked: true }] }).mockResolvedValue({ rows: [] });
		insertExecute.mockResolvedValue(undefined);
		selectExecute
			.mockResolvedValueOnce([
				{
					id: "user-1",
					username: "thedanni",
					avatar: "https://example.com/avatar.png",
					plan: Plan.Free,
					lastLogin: null,
					createdAt: new Date("2026-06-28T00:00:00.000Z"),
					updatedAt: new Date("2026-06-29T00:00:00.000Z"),
				},
			])
			.mockResolvedValueOnce([]);
	});

	it("includes creators without requiring an overlay, before public visibility filtering", async () => {
		const { refreshCommunitySnapshot } = await loadCommunity();

		const snapshot = await refreshCommunitySnapshot();

		expect(snapshot?.totalCount).toBe(1);
		expect(snapshot?.liveStatusKnownCount).toBe(0);
		expect(snapshot?.streamers.map((streamer) => streamer.id)).toEqual(["user-1"]);
		expect(queryBuilder.leftJoin).not.toHaveBeenCalled();
		expect(queryBuilder.innerJoin).not.toHaveBeenCalled();
		expect(snapshot?.streamers[0]).toHaveProperty("profileUrl", "/creators/thedanni");
	});

	it("keeps the stored profile URL when Twitch reports a different login and localized display name", async () => {
		getAppAccessToken.mockResolvedValue({ access_token: "local-fixture" });
		getUsersDetailsBulk.mockResolvedValue([{ id: "user-1", login: "current_login", display_name: "家姐" }]);
		const originalFetch = global.fetch;
		global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
		try {
			const { refreshCommunitySnapshot } = await loadCommunity();
			const snapshot = await refreshCommunitySnapshot();
			expect(snapshot?.streamers[0]).toMatchObject({ username: "current_login", displayName: "家姐", profileUrl: "/creators/thedanni" });
			expect(snapshot?.liveStatusKnownCount).toBe(1);
		} finally {
			global.fetch = originalFetch;
		}
	});

	it("marks only successful Twitch batches as known, including partial failures", async () => {
		selectExecute.mockReset();
		selectExecute.mockResolvedValueOnce(Array.from({ length: 101 }, (_, index) => ({ id: `creator-${index}`, username: `creator-${index}`, avatar: "", plan: Plan.Free, createdAt: new Date() }))).mockResolvedValueOnce([]);
		getAppAccessToken.mockResolvedValue({ access_token: "local-fixture" });
		const originalFetch = global.fetch;
		global.fetch = jest
			.fn()
			.mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ user_id: "creator-0", game_id: "509658", started_at: "2026-12-04T10:00:00Z" }] }) })
			.mockResolvedValueOnce({ ok: false });
		recordLiveObservation.mockResolvedValue(undefined);
		try {
			const { refreshCommunitySnapshot } = await loadCommunity();
			const result = await refreshCommunitySnapshot();
			expect(result).toMatchObject({ totalCount: 101, liveStatusKnownCount: 100, liveCount: 1 });
			// The crawler learns live streams and which creators the poll could actually check.
			const [observation] = recordLiveObservation.mock.calls[0];
			expect([...observation.live]).toEqual([["creator-0", { startedAt: "2026-12-04T10:00:00Z", gameId: "509658" }]]);
			expect(observation.known.size).toBe(100);
			expect(observation.known.has("creator-100")).toBe(false);
		} finally {
			global.fetch = originalFetch;
		}
	});

	it.each([{}, { data: [{ user_id: "outside-the-requested-batch" }] }])("does not treat an invalid Twitch response as confirmed offline: %j", async (payload) => {
		getAppAccessToken.mockResolvedValue({ access_token: "local-fixture" });
		const originalFetch = global.fetch;
		global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => payload });
		try {
			const { refreshCommunitySnapshot } = await loadCommunity();
			expect(await refreshCommunitySnapshot()).toMatchObject({ totalCount: 1, liveStatusKnownCount: 0, liveCount: 0 });
			expect(recordLiveObservation).not.toHaveBeenCalled();
		} finally {
			global.fetch = originalFetch;
		}
	});

	it("returns the opt-in ids for the community page separately", async () => {
		selectExecute.mockReset();
		selectExecute.mockResolvedValueOnce([{ id: "user-1" }]);

		const { fetchCommunityPageVisibleUserIds } = await loadCommunity();
		const visibleUserIds = await fetchCommunityPageVisibleUserIds(["user-1", "user-2"]);

		expect(visibleUserIds).toEqual(new Set(["user-1"]));
		expect(queryBuilder.where).toHaveBeenCalled();
	});

	it("builds a teaser list in server order and keeps the payload minimal", async () => {
		const { buildCommunityTeaserStreamers } = await import("@/app/community/community-data");

		const snapshot = {
			streamers: [
				{
					id: "offline",
					username: "offline",
					displayName: "Offline",
					avatar: "https://example.com/offline.png",
					plan: Plan.Free,
					viewCount: 10,
					partner: false,
					status: "offline" as const,
					lastActiveAt: "2026-06-28T00:00:00.000Z",
				},
				{
					id: "live",
					username: "live",
					displayName: "Live",
					avatar: "https://example.com/live.png",
					plan: Plan.Free,
					viewCount: 20,
					partner: false,
					status: "live" as const,
					lastActiveAt: "2026-06-28T01:00:00.000Z",
				},
				{
					id: "overlay",
					username: "overlay",
					displayName: "Overlay",
					avatar: "https://example.com/overlay.png",
					plan: Plan.Pro,
					viewCount: 30,
					partner: false,
					status: "live_with_overlay" as const,
					lastActiveAt: "2026-06-28T02:00:00.000Z",
				},
			],
			totalCount: 3,
			liveCount: 2,
			overlayActiveCount: 1,
			updatedAt: "2026-06-29T00:00:00.000Z",
		} satisfies CommunitySnapshot;

		const streamers = buildCommunityTeaserStreamers(snapshot, new Set(["overlay", "live", "offline"]));

		expect(streamers.map((streamer) => streamer.id)).toEqual(["overlay", "live", "offline"]);
		expect(streamers[0]).toEqual({
			id: "overlay",
			avatar: "https://example.com/overlay.png",
			displayName: "Overlay",
			plan: Plan.Pro,
			partner: false,
			status: "live_with_overlay",
		});
	});

	it("groups public community page streamers after filtering opt-out users", async () => {
		const { buildCommunityPageGroups } = await import("@/app/community/community-data");

		const snapshot = {
			streamers: [
				{
					id: "partner",
					username: "partner",
					displayName: "Partner",
					avatar: "https://example.com/partner.png",
					plan: Plan.Free,
					viewCount: 10,
					partner: true,
					status: "offline" as const,
					lastActiveAt: "2026-06-28T00:00:00.000Z",
				},
				{
					id: "offline",
					username: "offline",
					displayName: "Offline",
					avatar: "https://example.com/offline.png",
					plan: Plan.Free,
					viewCount: 20,
					partner: false,
					status: "offline" as const,
					lastActiveAt: "2026-06-28T01:00:00.000Z",
				},
				{
					id: "hidden",
					username: "hidden",
					displayName: "Hidden",
					avatar: "https://example.com/hidden.png",
					plan: Plan.Pro,
					viewCount: 30,
					partner: false,
					status: "live" as const,
					lastActiveAt: "2026-06-28T02:00:00.000Z",
				},
			],
			totalCount: 3,
			liveCount: 1,
			overlayActiveCount: 0,
			updatedAt: "2026-06-29T00:00:00.000Z",
		} satisfies CommunitySnapshot;

		const groups = buildCommunityPageGroups(snapshot, new Set(["partner", "offline"]));

		expect(groups.map((group) => group.key)).toEqual(["partners", "offline"]);
		expect(groups[0]?.streamers.map((streamer) => streamer.id)).toEqual(["partner"]);
		expect(groups[1]?.streamers.map((streamer) => streamer.id)).toEqual(["partner", "offline"]);
		expect(groups[0]?.streamers[0]).toEqual(expect.objectContaining({ twitchUrl: "https://twitch.tv/partner" }));
	});
});

describe("community OBS presence", () => {
	const streamer = { id: "user-1", username: "user", displayName: "User", avatar: "avatar", plan: Plan.Free, viewCount: 0, partner: false, lastActiveAt: "2026-10-04T00:00:00.000Z" };
	const cachedSnapshot = (status: "live" | "live_with_overlay" | "offline"): CommunitySnapshot => ({ streamers: [{ ...streamer, status }], totalCount: 1, liveCount: status === "offline" ? 0 : 1, overlayActiveCount: status === "live_with_overlay" ? 1 : 0, updatedAt: streamer.lastActiveAt });
	beforeEach(() => {
		jest.clearAllMocks();
		selectExecute.mockReset();
		getActiveOverlayOwnerIds.mockReturnValue(new Set());
	});
	it("clears a disconnected overlay badge even while the Twitch snapshot remains cached", async () => {
		selectExecute.mockResolvedValueOnce([{ value: JSON.stringify(cachedSnapshot("live_with_overlay")) }]);
		const { getCommunitySnapshot } = await loadCommunity();
		const result = await getCommunitySnapshot();
		expect(result.streamers[0].status).toBe("live");
		expect(result.liveCount).toBe(1);
		expect(result.overlayActiveCount).toBe(0);
		expect(selectExecute).toHaveBeenCalledTimes(1);
	});
	it("recognizes a newly active overlay without waiting for a Twitch refresh", async () => {
		selectExecute.mockResolvedValueOnce([{ value: JSON.stringify(cachedSnapshot("live")) }]);
		getActiveOverlayOwnerIds.mockReturnValue(new Set(["user-1"]));
		const { getCommunitySnapshot } = await loadCommunity();
		const result = await getCommunitySnapshot();
		expect(result.streamers[0].status).toBe("live_with_overlay");
		expect(result.overlayActiveCount).toBe(1);
	});
	it("does not label an offline Twitch channel live even with active OBS output", async () => {
		selectExecute.mockResolvedValueOnce([{ value: JSON.stringify(cachedSnapshot("offline")) }]);
		getActiveOverlayOwnerIds.mockReturnValue(new Set(["user-1"]));
		const { getCommunitySnapshot } = await loadCommunity();
		const result = await getCommunitySnapshot();
		expect(result.streamers[0].status).toBe("offline");
		expect(result.liveCount).toBe(0);
		expect(result.overlayActiveCount).toBe(0);
	});
	it("does not count presence from another owner's overlay", async () => {
		selectExecute.mockResolvedValueOnce([{ value: JSON.stringify(cachedSnapshot("live")) }]);
		getActiveOverlayOwnerIds.mockReturnValue(new Set(["other-owner"]));
		const { getCommunitySnapshot } = await loadCommunity();
		expect((await getCommunitySnapshot()).streamers[0].status).toBe("live");
	});
});

describe("crawler live-state hand-off", () => {
	it("keeps the community snapshot when recording crawler live state fails", async () => {
		selectExecute.mockReset();
		selectExecute.mockResolvedValueOnce([{ id: "creator-0", username: "creator-0", avatar: "", plan: Plan.Free, createdAt: new Date() }]).mockResolvedValueOnce([]);
		getAppAccessToken.mockResolvedValue({ access_token: "local-fixture" });
		getActiveOverlayOwnerIds.mockReturnValue(new Set());
		recordLiveObservation.mockRejectedValueOnce(new Error("database unavailable"));
		const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
		const originalFetch = global.fetch;
		global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [] }) });
		try {
			const { refreshCommunitySnapshot } = await loadCommunity();
			expect(await refreshCommunitySnapshot()).toMatchObject({ totalCount: 1, liveStatusKnownCount: 1, liveCount: 0 });
			expect(error).toHaveBeenCalledWith("[community] failed to record crawl live state", expect.any(Error));
		} finally {
			global.fetch = originalFetch;
			error.mockRestore();
		}
	});
});
