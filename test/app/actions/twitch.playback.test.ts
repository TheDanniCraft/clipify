/** @jest-environment node */
export {};

import axios from "axios";

const getAccessToken = jest.fn();
const getAccessTokenServer = jest.fn();
const getOverlayBySecret = jest.fn();
const getOverlayPublic = jest.fn();
const getClipQueueByOverlayId = jest.fn();
const getModQueueByBroadcasterId = jest.fn();
const getPlaylistRuntimeClipsForOwnerServer = jest.fn();
const getTwitchCache = jest.fn();
const getTwitchCacheByPrefixEntries = jest.fn();
const setTwitchCache = jest.fn();
const setTwitchCacheBatch = jest.fn();
const getAccessTokenInternal = jest.fn();
const connect = jest.fn();
const signalCrawlDemand = jest.fn();
const readLiveState = jest.fn();
jest.mock("@/server/clip-crawler/queue", () => ({ signalCrawlDemand: (...args: unknown[]) => signalCrawlDemand(...args) }));
jest.mock("@/server/clip-crawler/live-signals", () => ({ readLiveState: () => readLiveState(), liveStatusFor: jest.requireActual("@/server/clip-crawler/live-signals").liveStatusFor }));
const authorizeCreatorOperation = jest.fn();

jest.mock("@actions/database", () => ({
	deleteTwitchCacheByPrefix: jest.fn(),
	deleteTwitchCacheKeys: jest.fn(),
	getAccessToken: (...args: unknown[]) => getAccessToken(...args),
	getAccessTokenServer: (...args: unknown[]) => getAccessTokenServer(...args),
	getAccessTokenResultServer: jest.fn(),
	getOverlayBySecret: (...args: unknown[]) => getOverlayBySecret(...args),
	getOverlayPublic: (...args: unknown[]) => getOverlayPublic(...args),
	getClipQueueByOverlayId: (...args: unknown[]) => getClipQueueByOverlayId(...args),
	getModQueueByBroadcasterId: (...args: unknown[]) => getModQueueByBroadcasterId(...args),
	getPlaylistRuntimeClipsForOwnerServer: (...args: unknown[]) => getPlaylistRuntimeClipsForOwnerServer(...args),
	getTwitchCache: (...args: unknown[]) => getTwitchCache(...args),
	getTwitchCacheBatch: jest.fn(),
	getTwitchCacheByPrefixEntries: (...args: unknown[]) => getTwitchCacheByPrefixEntries(...args),
	getTwitchCacheEntry: jest.fn(),
	getTwitchCacheStale: jest.fn(),
	getTwitchCacheStaleBatch: jest.fn(),
	setTwitchCache: (...args: unknown[]) => setTwitchCache(...args),
	setTwitchCacheBatch: (...args: unknown[]) => setTwitchCacheBatch(...args),
}));

jest.mock("@/db/client", () => ({
	dbPool: {
		connect: (...args: unknown[]) => connect(...args),
	},
}));

jest.mock("@/server/tokens", () => ({
	getAccessTokenInternal: (...args: unknown[]) => getAccessTokenInternal(...args),
}));

jest.mock("@/auth/authorize-operation", () => ({
	authorizeCreatorOperation: (...args: unknown[]) => authorizeCreatorOperation(...args),
}));

function buildClip(id: string, overrides: Partial<Record<string, unknown>> = {}) {
	return {
		id,
		url: `https://clips.twitch.tv/${id}`,
		embed_url: `https://clips.twitch.tv/embed?clip=${id}`,
		broadcaster_id: "owner-1",
		broadcaster_name: "owner",
		creator_id: `creator-${id}`,
		creator_name: `Creator-${id}`,
		video_id: "video-1",
		game_id: "game-1",
		language: "en",
		title: `clip-${id}`,
		view_count: 10,
		created_at: "2026-03-08T00:00:00.000Z",
		thumbnail_url: "https://thumb",
		duration: 30,
		...overrides,
	};
}

function buildOverlay(overrides: Partial<Record<string, unknown>> = {}) {
	return {
		id: "overlay-1",
		ownerId: "owner-1",
		secret: "secret",
		name: "Overlay",
		status: "active",
		type: "All",
		playlistId: null,
		rewardId: null,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		updatedAt: new Date("2026-01-01T00:00:00.000Z"),
		lastUsedAt: null,
		minClipDuration: 0,
		maxClipDuration: 60,
		maxDurationMode: "filter",
		minClipViews: 0,
		blacklistWords: [],
		playbackMode: "random",
		preferCurrentCategory: false,
		clipCreatorsOnly: [],
		clipCreatorsBlocked: [],
		clipPackSize: 100,
		playerVolume: 50,
		showChannelInfo: true,
		showClipInfo: true,
		showTimer: false,
		showProgressBar: false,
		overlayInfoFadeOutSeconds: 6,
		themeFontFamily: "inherit",
		themeTextColor: "#FFFFFF",
		themeAccentColor: "#7C3AED",
		themeBackgroundColor: "rgba(10,10,10,0.65)",
		progressBarStartColor: "#26018E",
		progressBarEndColor: "#8D42F9",
		borderSize: 0,
		borderRadius: 10,
		effectScanlines: false,
		effectStatic: false,
		effectCrt: false,
		channelInfoX: 0,
		channelInfoY: 0,
		clipInfoX: 100,
		clipInfoY: 100,
		timerX: 100,
		timerY: 0,
		channelScale: 100,
		clipScale: 100,
		timerScale: 100,
		...overrides,
	} as never;
}

function cacheEntriesFromClips(clips: ReturnType<typeof buildClip>[]) {
	return clips.map((clip) => ({
		key: `clip:owner-1:${clip.id}`,
		value: clip,
	}));
}

function createLockClient(locked: boolean) {
	return {
		query: jest.fn().mockResolvedValue({ rows: [{ locked }] }),
		release: jest.fn(),
	};
}

async function loadTwitch() {
	return import("@/app/actions/twitch");
}

describe("actions/twitch playback and cache behavior", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.restoreAllMocks();
		connect.mockResolvedValue(createLockClient(false));
		signalCrawlDemand.mockResolvedValue(true);
		readLiveState.mockResolvedValue(null);
		getAccessToken.mockResolvedValue({ accessToken: "token" });
		getAccessTokenServer.mockResolvedValue({ accessToken: "token" });
		getAccessTokenInternal.mockResolvedValue({ accessToken: "token" });
		getOverlayBySecret.mockResolvedValue(buildOverlay());
		getOverlayPublic.mockResolvedValue(buildOverlay());
		getClipQueueByOverlayId.mockResolvedValue([]);
		getModQueueByBroadcasterId.mockResolvedValue([]);
		authorizeCreatorOperation.mockResolvedValue({ allowed: true });
		getPlaylistRuntimeClipsForOwnerServer.mockResolvedValue([]);
		getTwitchCache.mockResolvedValue({});
		getTwitchCacheByPrefixEntries.mockResolvedValue([]);
	});

	it("does not expose another owner's cached clips without access", async () => {
		authorizeCreatorOperation.mockResolvedValue({ allowed: false, code: "ACCESS_PATH_REQUIRED" });
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("private-selection")]));
		const { getCachedClipsByOwner, getTwitchClips } = await loadTwitch();

		await expect(getCachedClipsByOwner("owner-1")).resolves.toEqual([]);
		await expect(getTwitchClips(buildOverlay(), "All" as never, true)).resolves.toEqual([]);
		expect(getTwitchCacheByPrefixEntries).not.toHaveBeenCalled();
	});

	it("allows an authorized playlist reader to list cached clips", async () => {
		authorizeCreatorOperation.mockResolvedValueOnce({ allowed: false, code: "PERMISSION_DENIED" }).mockResolvedValueOnce({ allowed: true });
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("owned-clip"), buildClip("foreign-clip", { broadcaster_id: "other-owner" })]));
		const { getCachedClipsByOwner } = await loadTwitch();

		await expect(getCachedClipsByOwner("owner-1")).resolves.toEqual([buildClip("owned-clip")]);
		expect(authorizeCreatorOperation).toHaveBeenNthCalledWith(2, { creatorId: "owner-1", resourceOwnerId: "owner-1", permission: "playlist:read" });
	});

	it("filters clips using duration, blacklist, creator and view constraints, then sorts by top mode", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:top-1", value: buildClip("top-1", { creator_name: "Allowed", creator_id: "allowed", title: "Good Clip", duration: 25, view_count: 120 }) },
			{ key: "clip:owner-1:top-2", value: buildClip("top-2", { creator_name: "Allowed", creator_id: "allowed", title: "Best Clip", duration: 25, view_count: 220 }) },
			{ key: "clip:owner-1:too-short", value: buildClip("too-short", { creator_name: "Allowed", creator_id: "allowed", duration: 2, view_count: 500 }) },
			{ key: "clip:owner-1:blacklisted", value: buildClip("blacklisted", { creator_name: "Allowed", creator_id: "allowed", title: "spoiler ending", duration: 30, view_count: 400 }) },
			{ key: "clip:owner-1:blocked-creator", value: buildClip("blocked-creator", { creator_name: "BlockedOne", creator_id: "blocked", duration: 30, view_count: 400 }) },
			{ key: "clip:owner-1:low-views", value: buildClip("low-views", { creator_name: "Allowed", creator_id: "allowed", duration: 30, view_count: 3 }) },
		]);

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(
			buildOverlay({
				minClipDuration: 10,
				maxClipDuration: 60,
				blacklistWords: ["spoiler"],
				clipCreatorsOnly: ["allowed"],
				clipCreatorsBlocked: ["blockedone"],
				minClipViews: 100,
				playbackMode: "top",
			}),
		);

		expect(clips.map((clip) => clip.id)).toEqual(["top-2", "top-1"]);
	});

	it("short-circuits Queue overlays without reading cached clips", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("would-not-load")]));

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay({ type: "Queue" }));

		expect(clips).toEqual([]);
		expect(getTwitchCacheByPrefixEntries).not.toHaveBeenCalled();
		expect(connect).not.toHaveBeenCalled();
	});

	it("loads playlist overlays from playlist snapshots instead of cache sync", async () => {
		getPlaylistRuntimeClipsForOwnerServer.mockResolvedValue([buildClip("playlist-1"), buildClip("playlist-2")]);
		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay({ type: "Playlist", playlistId: "playlist-1" }));

		expect(clips.map((clip) => clip.id)).toEqual(["playlist-1", "playlist-2"]);
		expect(getPlaylistRuntimeClipsForOwnerServer).toHaveBeenCalledWith("owner-1", "playlist-1");
		expect(getTwitchCacheByPrefixEntries).not.toHaveBeenCalled();
	});

	it("filters numeric time-window overlay types and drops invalid created_at values", async () => {
		const now = Date.now();
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("recent-clip", { created_at: new Date(now - 6 * 60 * 60 * 1000).toISOString() }), buildClip("old-clip", { created_at: new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString() }), buildClip("invalid-date", { created_at: "not-a-date" })]));

		const { getTwitchClips } = await loadTwitch();
		const lastDay = await getTwitchClips(buildOverlay(), "1" as never, true);
		const lastThirtyDays = await getTwitchClips(buildOverlay(), "30" as never, true);

		expect(lastDay.map((clip) => clip.id)).toEqual(["recent-clip"]);
		expect(lastThirtyDays.map((clip) => clip.id)).toEqual(["recent-clip", "old-clip"]);
	});

	it("ignores non-numeric overlay type values and leaves clip list unchanged", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("clip-a"), buildClip("clip-b")]));

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay(), "not-a-number" as never, true);

		expect(clips.map((clip) => clip.id)).toEqual(["clip-a", "clip-b"]);
	});

	it("bypasses all clip filters when skipFilter is true, even in top playback mode", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(
			cacheEntriesFromClips([
				buildClip("short", { duration: 5, view_count: 5, title: "short title", creator_name: "Other" }),
				buildClip("blocked-word", { duration: 20, title: "spoiler ending", view_count: 20, creator_name: "Allowed", creator_id: "allowed" }),
				buildClip("blocked-creator", { duration: 20, title: "clean", view_count: 30, creator_name: "Blocked", creator_id: "blocked-id" }),
				buildClip("good", { duration: 20, title: "clean", view_count: 40, creator_name: "Allowed", creator_id: "allowed" }),
			]),
		);

		const strictOverlay = buildOverlay({
			minClipDuration: 10,
			maxClipDuration: 30,
			blacklistWords: ["spoiler"],
			clipCreatorsOnly: ["allowed"],
			clipCreatorsBlocked: ["blocked-id"],
			minClipViews: 25,
			playbackMode: "top",
		});
		const { getTwitchClips } = await loadTwitch();
		const filtered = await getTwitchClips(strictOverlay);
		const unfiltered = await getTwitchClips(strictOverlay, undefined, true);

		expect(filtered.map((clip) => clip.id)).toEqual(["good"]);
		expect(unfiltered.map((clip) => clip.id)).toEqual(["short", "blocked-word", "blocked-creator", "good"]);
	});

	it("matches creator allow and block lists by id case-insensitively", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("allowed-id", { creator_id: "Creator-Allowed", creator_name: "Someone", title: "clean", duration: 20, view_count: 50 }), buildClip("blocked-id", { creator_id: "Creator-Blocked", creator_name: "Someone", title: "clean", duration: 20, view_count: 50 }), buildClip("not-listed", { creator_id: "Creator-Other", creator_name: "Someone", title: "clean", duration: 20, view_count: 50 })]));

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(
			buildOverlay({
				clipCreatorsOnly: ["creator-allowed", "creator-blocked", "creator-other"],
				clipCreatorsBlocked: ["CREATOR-BLOCKED"],
			}),
		);

		expect(clips.map((clip) => clip.id)).toEqual(["allowed-id", "not-listed"]);
	});

	it("filters by categoriesOnly and categoriesBlocked", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("cat-allowed", { game_id: "123" }), buildClip("cat-blocked", { game_id: "456" }), buildClip("cat-other", { game_id: "789" })]));

		const { getTwitchClips } = await loadTwitch();

		// Test categoriesOnly
		const onlyClips = await getTwitchClips(
			buildOverlay({
				categoriesOnly: ["123"],
			}),
		);
		expect(onlyClips.map((clip) => clip.id)).toEqual(["cat-allowed"]);

		// Test categoriesBlocked
		const blockedClips = await getTwitchClips(
			buildOverlay({
				categoriesBlocked: ["456"],
			}),
		);
		expect(blockedClips.map((clip) => clip.id)).toEqual(["cat-allowed", "cat-other"]);

		// Test both
		const bothClips = await getTwitchClips(
			buildOverlay({
				categoriesOnly: ["123", "789"],
				categoriesBlocked: ["789"],
			}),
		);
		expect(bothClips.map((clip) => clip.id)).toEqual(["cat-allowed"]);
	});

	it("prefers current category clips when category preference is enabled", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:cat-a", value: buildClip("cat-a", { game_id: "game-a", view_count: 100 }) },
			{ key: "clip:owner-1:cat-b", value: buildClip("cat-b", { game_id: "game-b", view_count: 50 }) },
		]);
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [{ game_id: "game-b" }],
			},
		} as never);

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay({ preferCurrentCategory: true }));

		expect(clips.map((clip) => clip.id)).toEqual(["cat-b"]);
	});

	it("keeps full clip set when preferCurrentCategory has no access token or no matching game", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:cat-a", value: buildClip("cat-a", { game_id: "game-a", view_count: 30 }) },
			{ key: "clip:owner-1:cat-b", value: buildClip("cat-b", { game_id: "game-b", view_count: 20 }) },
		]);

		getAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ accessToken: "token" });
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [{ game_id: "game-z" }],
			},
		} as never);

		const { getTwitchClips } = await loadTwitch();
		const noToken = await getTwitchClips(buildOverlay({ preferCurrentCategory: true }), undefined, true);
		const noMatch = await getTwitchClips(buildOverlay({ preferCurrentCategory: true }), undefined, false);

		expect(noToken.map((clip) => clip.id)).toEqual(["cat-a", "cat-b"]);
		expect(noMatch.map((clip) => clip.id)).toEqual(["cat-a", "cat-b"]);
	});

	it("falls back to full filtered clip set when current-category lookup fails", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:cat-a", value: buildClip("cat-a", { game_id: "game-a", view_count: 20 }) },
			{ key: "clip:owner-1:cat-b", value: buildClip("cat-b", { game_id: "game-b", view_count: 10 }) },
		]);
		const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
		jest.spyOn(axios, "get").mockRejectedValue(new Error("twitch unavailable"));

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay({ preferCurrentCategory: true, playbackMode: "top" }));

		expect(clips.map((clip) => clip.id)).toEqual(["cat-a", "cat-b"]);
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("supports featured and time-window overlay types", async () => {
		const now = Date.now();
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:featured", value: buildClip("featured", { created_at: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(), is_featured: true }) },
			{ key: "clip:owner-1:not-featured", value: buildClip("not-featured", { created_at: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(), is_featured: false }) },
			{ key: "clip:owner-1:old", value: buildClip("old", { created_at: new Date(now - 12 * 24 * 60 * 60 * 1000).toISOString(), is_featured: true }) },
		]);

		const { getTwitchClips } = await loadTwitch();
		const featured = await getTwitchClips(buildOverlay(), "Featured" as never, true);
		const lastWeek = await getTwitchClips(buildOverlay(), "7" as never, true);

		expect(featured.map((clip) => clip.id)).toEqual(["featured", "old"]);
		expect(lastWeek.map((clip) => clip.id)).toEqual(["featured", "not-featured"]);
	});

	it("builds top batches with exclusions and falls back to all clips when exclusions remove everything", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "top" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:clip-a", value: buildClip("clip-a", { view_count: 20 }) },
			{ key: "clip:owner-1:clip-b", value: buildClip("clip-b", { view_count: 60 }) },
			{ key: "clip:owner-1:clip-c", value: buildClip("clip-c", { view_count: 100 }) },
		]);

		const { getTwitchClipBatch } = await loadTwitch();
		const nonExcluded = await getTwitchClipBatch("overlay-1", undefined, undefined, ["clip-c"], 2, true);
		const fallbackAll = await getTwitchClipBatch("overlay-1", undefined, undefined, ["clip-a", "clip-b", "clip-c"], 2, true);

		expect(nonExcluded.map((clip) => clip.id)).toEqual(["clip-b", "clip-a"]);
		expect(fallbackAll.map((clip) => clip.id)).toEqual(["clip-c", "clip-b"]);
	});

	it("keeps public batch requests within the stored overlay type and filters", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ type: "All", playlistId: "playlist-1", minClipViews: 100 }));
		getPlaylistRuntimeClipsForOwnerServer.mockResolvedValue([buildClip("curated")]);
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("filtered-out", { view_count: 10 })]));
		const { getTwitchClipBatch } = await loadTwitch();

		await expect(getTwitchClipBatch("overlay-1", undefined, "Playlist" as never, [], 50, true)).resolves.toEqual([]);
		expect(getPlaylistRuntimeClipsForOwnerServer).not.toHaveBeenCalled();
	});

	it("does not let an overlay secret broaden a Queue overlay into the full cache", async () => {
		getOverlayBySecret.mockResolvedValue(buildOverlay({ type: "Queue" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("not-queued")]));
		const { getTwitchClipBatch } = await loadTwitch();

		await expect(getTwitchClipBatch("overlay-1", "secret", "All" as never, [], 50, true)).resolves.toEqual([]);
		expect(getTwitchCacheByPrefixEntries).not.toHaveBeenCalled();
	});

	it("does not return clips for a paused or disabled public overlay", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("hidden")]));
		const { getTwitchClipBatch } = await loadTwitch();
		getOverlayPublic.mockResolvedValueOnce(buildOverlay({ status: "paused" })).mockResolvedValueOnce(buildOverlay({ ownerDisabled: true }));

		await expect(getTwitchClipBatch("overlay-1")).resolves.toEqual([]);
		await expect(getTwitchClipBatch("overlay-1")).resolves.toEqual([]);
		expect(getTwitchCacheByPrefixEntries).not.toHaveBeenCalled();
	});

	it("uses created_at as top-mode tie-breaker when view counts are equal", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "top" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("older", { view_count: 100, created_at: "2026-03-01T00:00:00.000Z" }), buildClip("newer", { view_count: 100, created_at: "2026-03-09T00:00:00.000Z" }), buildClip("lower", { view_count: 10, created_at: "2026-03-10T00:00:00.000Z" })]));

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 3, true);

		expect(batch.map((clip) => clip.id)).toEqual(["newer", "older", "lower"]);
	});

	it("serves cached clips without calling Twitch and pulls the creator's next scan forward", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([{ key: "clip:owner-1:cached-1", value: buildClip("cached-1", { view_count: 42 }) }]);
		const get = jest.spyOn(axios, "get");

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay());

		expect(clips.map((clip) => clip.id)).toEqual(["cached-1"]);
		expect(get).not.toHaveBeenCalled();
		expect(connect).not.toHaveBeenCalled();
		expect(signalCrawlDemand).toHaveBeenCalledWith("owner-1");
	});

	it("uses the live snapshot's category without asking Twitch", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:cat-a", value: buildClip("cat-a", { game_id: "game-a", view_count: 100 }) },
			{ key: "clip:owner-1:cat-b", value: buildClip("cat-b", { game_id: "game-b", view_count: 50 }) },
		]);
		readLiveState.mockResolvedValue({ updatedAt: new Date().toISOString(), live: { "owner-1": { gameId: "game-a" } }, endedAt: {} });
		const get = jest.spyOn(axios, "get");

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay({ preferCurrentCategory: true }));

		expect(clips.map((clip) => clip.id)).toEqual(["cat-a"]);
		expect(get).not.toHaveBeenCalled();
	});

	it("returns unique smart-shuffle batches up to requested size", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "smart_shuffle" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:aa", value: buildClip("aa", { view_count: 10, game_id: "a", creator_id: "x", creator_name: "x" }) },
			{ key: "clip:owner-1:bb", value: buildClip("bb", { view_count: 20, game_id: "a", creator_id: "y", creator_name: "y" }) },
			{ key: "clip:owner-1:cc", value: buildClip("cc", { view_count: 30, game_id: "b", creator_id: "z", creator_name: "z" }) },
			{ key: "clip:owner-1:dd", value: buildClip("dd", { view_count: 40, game_id: "c", creator_id: "w", creator_name: "w" }) },
		]);
		jest.spyOn(Math, "random").mockReturnValue(0.2);

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 3, true);

		expect(batch).toHaveLength(3);
		expect(new Set(batch.map((clip) => clip.id)).size).toBe(3);
	});

	it("builds randomized batches for random playback mode", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "random" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:r1", value: buildClip("r1", { view_count: 10 }) },
			{ key: "clip:owner-1:r2", value: buildClip("r2", { view_count: 20 }) },
			{ key: "clip:owner-1:r3", value: buildClip("r3", { view_count: 30 }) },
		]);
		jest.spyOn(Math, "random").mockReturnValue(0.5);

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 2, true);

		expect(batch).toHaveLength(2);
		expect(batch.every((clip) => ["r1", "r2", "r3"].includes(clip.id))).toBe(true);
	});

	it("builds ordered batches for order playback mode", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "order" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("o1", { view_count: 30 }), buildClip("o2", { view_count: 20 }), buildClip("o3", { view_count: 10 })]));

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 2, true);

		expect(batch.map((clip) => clip.id)).toEqual(["o1", "o2"]);
	});

	it("falls back to all candidates in random mode when exclusions remove the full set and clamps batch size", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "random" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("rand-a", { view_count: 10 }), buildClip("rand-b", { view_count: 20 }), buildClip("rand-c", { view_count: 30 })]));
		jest.spyOn(Math, "random").mockReturnValue(0.3);

		const { getTwitchClipBatch } = await loadTwitch();
		const fallbackAll = await getTwitchClipBatch("overlay-1", undefined, undefined, ["rand-a", "rand-b", "rand-c"], 999, true);
		const minClamped = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 0, true);

		expect(fallbackAll).toHaveLength(3);
		expect(new Set(fallbackAll.map((clip) => clip.id))).toEqual(new Set(["rand-a", "rand-b", "rand-c"]));
		expect(minClamped).toHaveLength(1);
	});

	it("respects exclusions in smart-shuffle mode and keeps output unique", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "smart_shuffle" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("smart-a", { view_count: 10, creator_id: "ca", creator_name: "ca", game_id: "ga" }), buildClip("smart-b", { view_count: 20, creator_id: "cb", creator_name: "cb", game_id: "gb" }), buildClip("smart-c", { view_count: 30, creator_id: "cc", creator_name: "cc", game_id: "gc" }), buildClip("smart-d", { view_count: 40, creator_id: "cd", creator_name: "cd", game_id: "gd" })]));
		jest.spyOn(Math, "random").mockReturnValue(0.2);

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, ["smart-d"], 3, true);

		expect(batch).toHaveLength(3);
		expect(batch.some((clip) => clip.id === "smart-d")).toBe(false);
		expect(new Set(batch.map((clip) => clip.id)).size).toBe(3);
	});

	it("stops smart-shuffle selection when candidate removal lookup fails", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay({ playbackMode: "smart_shuffle" }));
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{ key: "clip:owner-1:s1", value: buildClip("s1", { view_count: 15, game_id: "a", creator_id: "ca", creator_name: "ca" }) },
			{ key: "clip:owner-1:s2", value: buildClip("s2", { view_count: 25, game_id: "b", creator_id: "cb", creator_name: "cb" }) },
		]);
		jest.spyOn(Math, "random").mockReturnValue(0.1);
		jest.spyOn(Array.prototype, "findIndex").mockReturnValue(-1);

		const { getTwitchClipBatch } = await loadTwitch();
		const batch = await getTwitchClipBatch("overlay-1", undefined, undefined, [], 5, true);

		expect(batch).toHaveLength(1);
	});

	it("returns null for freshly validated unavailable clips without revalidating immediately", async () => {
		const clip = buildClip("fresh-unavailable");
		getTwitchCache.mockResolvedValue({
			clip,
			unavailable: true,
			lastValidatedAt: new Date().toISOString(),
		});
		const axiosSpy = jest.spyOn(axios, "get");

		const { resolvePlayableClip } = await loadTwitch();
		const resolved = await resolvePlayableClip("overlay-1", clip, "secret");

		expect(resolved).toBeNull();
		expect(axiosSpy).not.toHaveBeenCalled();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("revalidates stale clips and updates cache when clip is still available", async () => {
		const staleClip = buildClip("stale-clip", { title: "Old title" });
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([staleClip]));
		getTwitchCache.mockResolvedValue({
			clip: staleClip,
			lastValidatedAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [buildClip("stale-clip", { title: "Fresh title" })],
			},
		} as never);

		const { resolvePlayableClip } = await loadTwitch();
		const resolved = await resolvePlayableClip("overlay-1", staleClip, "secret");

		expect(resolved?.title).toBe("Fresh title");
		expect(setTwitchCache).toHaveBeenCalledWith(
			"clip",
			"clip:owner-1:stale-clip",
			expect.objectContaining({
				unavailable: false,
				clip: expect.objectContaining({ id: "stale-clip", title: "Fresh title" }),
			}),
		);
	});

	it("marks stale clips unavailable when Twitch no longer returns them", async () => {
		const staleClip = buildClip("missing-clip");
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([staleClip]));
		getTwitchCache.mockResolvedValue({
			clip: staleClip,
			lastValidatedAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [],
			},
		} as never);

		const { resolvePlayableClip } = await loadTwitch();
		const resolved = await resolvePlayableClip("overlay-1", staleClip, "secret");

		expect(resolved).toBeNull();
		expect(setTwitchCache).toHaveBeenCalledWith(
			"clip",
			"clip:owner-1:missing-clip",
			expect.objectContaining({
				unavailable: true,
				clip: expect.objectContaining({ id: "missing-clip" }),
			}),
		);
	});

	it("returns fresh cached clip immediately without revalidating", async () => {
		const fallback = buildClip("fresh-cache", { title: "fallback-title" });
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([fallback]));
		getTwitchCache.mockResolvedValue({
			clip: buildClip("fresh-cache", { title: "cached-title" }),
			lastValidatedAt: new Date().toISOString(),
		});
		const axiosSpy = jest.spyOn(axios, "get");

		const { resolvePlayableClip } = await loadTwitch();
		const resolved = await resolvePlayableClip("overlay-1", fallback, "secret");

		expect(resolved?.title).toBe("cached-title");
		expect(axiosSpy).not.toHaveBeenCalled();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("keeps public overlay playback working for a selected owner clip", async () => {
		const clip = buildClip("public-selected");
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([clip]));
		getTwitchCache.mockResolvedValue({ clip, lastValidatedAt: new Date().toISOString() });
		const { resolvePlayableClip } = await loadTwitch();

		await expect(resolvePlayableClip("overlay-1", clip)).resolves.toEqual(clip);
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("rejects a clip outside the authorized overlay before writing cache state", async () => {
		getOverlayPublic.mockResolvedValue(buildOverlay());
		getTwitchCache.mockResolvedValue(null);
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([buildClip("foreign", { broadcaster_id: "other-owner" })]));
		const axiosSpy = jest.spyOn(axios, "get");
		const { resolvePlayableClip } = await loadTwitch();

		await expect(resolvePlayableClip("overlay-1", buildClip("foreign", { broadcaster_id: "other-owner" }))).resolves.toBeNull();
		expect(axiosSpy).not.toHaveBeenCalled();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("does not resolve a filtered-out cached clip with an overlay secret", async () => {
		const excluded = buildClip("filtered-out", { view_count: 10 });
		getOverlayBySecret.mockResolvedValue(buildOverlay({ minClipViews: 100 }));
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([excluded]));
		getTwitchCache.mockResolvedValue(excluded);
		const { resolvePlayableClip } = await loadTwitch();

		await expect(resolvePlayableClip("overlay-1", excluded, "secret")).resolves.toBeNull();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("plays an authorized queued foreign clip without storing it under the owner", async () => {
		const foreign = buildClip("queued-foreign", { broadcaster_id: "other-owner" });
		getTwitchCache.mockResolvedValue(null);
		getClipQueueByOverlayId.mockResolvedValue([{ clipId: foreign.id }]);
		jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [foreign] } } as never);
		const { resolvePlayableClip } = await loadTwitch();

		await expect(resolvePlayableClip("overlay-1", foreign, "secret")).resolves.toEqual(foreign);
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("does not mark a cached clip unavailable on a transient Twitch failure", async () => {
		const clip = buildClip("retry-later");
		getTwitchCacheByPrefixEntries.mockResolvedValue(cacheEntriesFromClips([clip]));
		getTwitchCache.mockResolvedValue({ clip, lastValidatedAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString() });
		jest.spyOn(axios, "get").mockRejectedValue(new Error("temporary network failure"));
		jest.spyOn(console, "error").mockImplementation(() => undefined);
		const { resolvePlayableClip } = await loadTwitch();

		await expect(resolvePlayableClip("overlay-1", clip, "secret")).resolves.toBeNull();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("excludes recently unavailable clips from owner cache until stale", async () => {
		const staleIso = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{
				key: "clip:owner-1:fresh-unavailable",
				value: {
					clip: buildClip("fresh-unavailable"),
					unavailable: true,
					lastValidatedAt: new Date().toISOString(),
				},
			},
			{
				key: "clip:owner-1:stale-unavailable",
				value: {
					clip: buildClip("stale-unavailable"),
					unavailable: true,
					lastValidatedAt: staleIso,
				},
			},
			{
				key: "clip:owner-1:normal-clip",
				value: buildClip("normal-clip"),
			},
			{
				key: "clip:owner-1:normal-clip-dup",
				value: buildClip("normal-clip"),
			},
		]);

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay());

		expect(clips.map((clip) => clip.id)).toEqual(["stale-unavailable", "normal-clip"]);
	});

	it("dedupes mixed legacy/raw cache entries and ignores malformed values", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([
			{
				key: "clip:owner-1:dup-wrapped",
				value: {
					clip: buildClip("dup"),
				},
			},
			{
				key: "clip:owner-1:dup-raw",
				value: buildClip("dup"),
			},
			{
				key: "clip:owner-1:invalid-shape",
				value: { random: true },
			},
			{
				key: "clip:owner-1:fresh-unavailable",
				value: {
					clip: buildClip("fresh-unavailable"),
					unavailable: true,
					lastValidatedAt: new Date().toISOString(),
				},
			},
			{
				key: "clip:owner-1:kept",
				value: buildClip("kept"),
			},
		]);

		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips(buildOverlay(), "All" as never, true);

		expect(clips.map((clip) => clip.id)).toEqual(["dup", "kept"]);
	});
});

jest.mock("@/server/clip-download-limit", () => ({ reserveTwitchClipDownloadRequest: jest.fn().mockResolvedValue({ allowed: true, remaining: 99 }) }));
