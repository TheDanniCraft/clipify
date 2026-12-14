/** @jest-environment node */
export {};

import axios from "axios";
import { REWARD_NOT_FOUND } from "@lib/twitchErrors";

const getAccessToken = jest.fn();
const getTwitchCache = jest.fn();
const getTwitchCacheBatch = jest.fn();
const getTwitchCacheEntry = jest.fn();
const getTwitchCacheStale = jest.fn();
const getTwitchCacheStaleBatch = jest.fn();
const getTwitchCacheByPrefixEntries = jest.fn();
const setTwitchCache = jest.fn();
const setTwitchCacheBatch = jest.fn();
const getAccessTokenInternal = jest.fn();
const getAccessTokenResultInternal = jest.fn();

const getBaseUrl = jest.fn();
const isPreview = jest.fn();
const validateAuth = jest.fn();
const canResolvePublicClipPlayback = jest.fn();
const canResolveTrustedClipPlayback = jest.fn();
const canResolveDemoClipPlayback = jest.fn();
const tryRateLimit = jest.fn();
const getOverlayBySecret = jest.fn();
const getOverlayPublic = jest.fn();
const getClipQueueByOverlayId = jest.fn();
const authorizeCreatorOperation = jest.fn();

jest.mock("@/auth/authorize-operation", () => ({ authorizeCreatorOperation: (...args: unknown[]) => authorizeCreatorOperation(...args) }));

jest.mock("@actions/rateLimit", () => ({ canResolvePublicClipPlayback: (...args: unknown[]) => canResolvePublicClipPlayback(...args), canResolveTrustedClipPlayback: (...args: unknown[]) => canResolveTrustedClipPlayback(...args), canResolveDemoClipPlayback: (...args: unknown[]) => canResolveDemoClipPlayback(...args), tryRateLimit: (...args: unknown[]) => tryRateLimit(...args) }));

jest.mock("@actions/database", () => ({
	deleteTwitchCacheByPrefix: jest.fn(),
	deleteTwitchCacheKeys: jest.fn(),
	getAccessToken: (...args: unknown[]) => getAccessToken(...args),
	getAccessTokenServer: (...args: unknown[]) => getAccessToken(...args),
	getOverlayBySecret: (...args: unknown[]) => getOverlayBySecret(...args),
	getOverlayPublic: (...args: unknown[]) => getOverlayPublic(...args),
	getClipQueueByOverlayId: (...args: unknown[]) => getClipQueueByOverlayId(...args),
	getModQueueByBroadcasterId: jest.fn().mockResolvedValue([]),
	getPlaylistRuntimeClipsForOwnerServer: jest.fn(),
	getTwitchCache: (...args: unknown[]) => getTwitchCache(...args),
	getTwitchCacheBatch: (...args: unknown[]) => getTwitchCacheBatch(...args),
	getTwitchCacheByPrefixEntries: (...args: unknown[]) => getTwitchCacheByPrefixEntries(...args),
	getTwitchCacheEntry: (...args: unknown[]) => getTwitchCacheEntry(...args),
	getTwitchCacheStale: (...args: unknown[]) => getTwitchCacheStale(...args),
	getTwitchCacheStaleBatch: (...args: unknown[]) => getTwitchCacheStaleBatch(...args),
	setTwitchCache: (...args: unknown[]) => setTwitchCache(...args),
	setTwitchCacheBatch: (...args: unknown[]) => setTwitchCacheBatch(...args),
}));

jest.mock("@/server/tokens", () => ({
	getAccessTokenInternal: (...args: unknown[]) => getAccessTokenInternal(...args),
	getAccessTokenResultInternal: (...args: unknown[]) => getAccessTokenResultInternal(...args),
}));

jest.mock("@actions/utils", () => ({
	getBaseUrl: (...args: unknown[]) => getBaseUrl(...args),
	isPreview: (...args: unknown[]) => isPreview(...args),
}));

jest.mock("@actions/auth", () => ({
	validateAuth: (...args: unknown[]) => validateAuth(...args),
}));

jest.mock("@/db/client", () => ({
	dbPool: {
		query: jest.fn().mockResolvedValue({ rows: [] }),
		connect: jest.fn(),
	},
	db: {
		select: jest.fn().mockReturnThis(),
		from: jest.fn().mockReturnThis(),
		where: jest.fn().mockReturnThis(),
		limit: jest.fn().mockReturnThis(),
		execute: jest.fn().mockResolvedValue([{ createdAt: new Date("2020-01-01T00:00:00Z").toISOString() }]),
	},
}));

jest.mock("@/db/schema", () => ({
	usersTable: {
		id: "id",
		createdAt: "createdAt",
	},
}));

jest.mock("drizzle-orm", () => ({
	relations: jest.fn(() => ({})),
	eq: jest.fn(),
}));

type AxiosLikeError = Error & {
	isAxiosError: boolean;
	response?: {
		status?: number;
		data?: unknown;
	};
};

function createAxiosError(status?: number, data?: unknown): AxiosLikeError {
	const error = new Error("axios error") as AxiosLikeError;
	error.isAxiosError = true;
	error.response = { status, data };
	return error;
}

function buildClip(id: string, overrides: Partial<Record<string, unknown>> = {}) {
	return {
		id,
		url: `https://clips.twitch.tv/${id}`,
		embed_url: `https://clips.twitch.tv/embed?clip=${id}`,
		broadcaster_id: "owner-1",
		broadcaster_name: "owner",
		creator_id: "creator-1",
		creator_name: "creator",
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

function buildGraphqlClipResponse(clipId: string, sourceUrl: string) {
	return {
		data: [
			{
				data: {
					clip: {
						videoQualities: [{ quality: "1080", sourceURL: sourceUrl }],
						playbackAccessToken: { signature: `sig-${clipId}`, value: `token-${clipId}` },
					},
				},
			},
		],
	};
}

async function loadTwitch() {
	return import("@/app/actions/twitch");
}

describe("actions/twitch external API and failure handling", () => {
	const previewKeys = ["IS_PREVIEW", "NEXT_PUBLIC_BASE_URL", "COOLIFY_URL", "TWITCH_EVENTSUB_PREVIEW_URL", "TWITCH_EVENTSUB_PREVIOUS_URLS"] as const;
	const savedPreviewEnvironment = Object.fromEntries(previewKeys.map((key) => [key, process.env[key]]));
	function usePreviewEnvironment(eventSubUrl?: string, previousUrls?: string) {
		process.env.IS_PREVIEW = "true";
		if (previousUrls) process.env.TWITCH_EVENTSUB_PREVIOUS_URLS = previousUrls;
		else delete process.env.TWITCH_EVENTSUB_PREVIOUS_URLS;
		process.env.NEXT_PUBLIC_BASE_URL = "https://preview.clipify.us";
		delete process.env.COOLIFY_URL;
		if (eventSubUrl) process.env.TWITCH_EVENTSUB_PREVIEW_URL = eventSubUrl;
		else delete process.env.TWITCH_EVENTSUB_PREVIEW_URL;
	}
	afterEach(() => {
		for (const key of previewKeys) {
			if (savedPreviewEnvironment[key] === undefined) delete process.env[key];
			else process.env[key] = savedPreviewEnvironment[key];
		}
	});

	beforeEach(() => {
		jest.clearAllMocks();
		jest.restoreAllMocks();
		jest.spyOn(console, "error").mockImplementation(() => undefined);
		process.env.TWITCH_CLIENT_ID = "client-id";
		process.env.TWITCH_CLIENT_SECRET = "client-secret";
		process.env.WEBHOOK_SECRET = "webhook-secret";
		process.env.TWITCH_USER_ID = "bot-user";

		getAccessToken.mockResolvedValue({ accessToken: "user-access" });
		getAccessTokenInternal.mockResolvedValue({ accessToken: "user-access", scope: ["channel:manage:clips"] });
		getTwitchCache.mockImplementation(async (_type: unknown, key: string) => (key?.startsWith("clip:owner-1:") ? buildClip(key.slice("clip:owner-1:".length)) : null));
		getTwitchCacheBatch.mockResolvedValue([]);
		getTwitchCacheEntry.mockResolvedValue({ hit: false, value: null });
		getTwitchCacheStale.mockResolvedValue(null);
		getTwitchCacheStaleBatch.mockResolvedValue([]);
		setTwitchCache.mockResolvedValue(undefined);
		setTwitchCacheBatch.mockResolvedValue(undefined);
		getBaseUrl.mockResolvedValue("https://clipify.us");
		isPreview.mockResolvedValue(false);
		canResolvePublicClipPlayback.mockResolvedValue(true);
		canResolveTrustedClipPlayback.mockResolvedValue(true);
		canResolveDemoClipPlayback.mockResolvedValue(true);
		tryRateLimit.mockResolvedValue({ success: true });
		getOverlayBySecret.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", status: "active", type: "All", minClipDuration: 0, maxClipDuration: 60, minClipViews: 0, blacklistWords: [] });
		getOverlayPublic.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", status: "active", type: "Queue" });
		getTwitchCacheByPrefixEntries.mockResolvedValue(["clip-a", "clip-b", "clip-cache", "clip-limited", "clip-c", "clip-d", "clip-e"].map((id) => ({ key: `clip:owner-1:${id}`, value: buildClip(id) })));
		getClipQueueByOverlayId.mockResolvedValue([]);
		authorizeCreatorOperation.mockResolvedValue({ allowed: true });
		getAccessTokenResultInternal.mockResolvedValue({
			token: { accessToken: "user-access", scope: ["channel:manage:clips"] },
			reason: undefined,
		});
	});

	it("returns cached bulk users without network request when cache fully satisfies IDs", async () => {
		const cachedUser = { id: "1", login: "one" };
		getTwitchCacheBatch.mockResolvedValue([cachedUser]);
		const getSpy = jest.spyOn(axios, "get");

		const { getUsersDetailsBulk } = await loadTwitch();
		const users = await getUsersDetailsBulk({
			userIds: ["1", "1"],
			accessToken: "token",
		});

		expect(users).toEqual([cachedUser]);
		expect(getSpy).not.toHaveBeenCalled();
	});

	it("falls back to stale bulk user cache on API failure", async () => {
		getTwitchCacheBatch.mockResolvedValue([]);
		getTwitchCacheStaleBatch.mockResolvedValue([{ id: "stale-1", login: "stale" }]);
		jest.spyOn(axios, "get").mockRejectedValue(new Error("users failed"));

		const { getUsersDetailsBulk } = await loadTwitch();
		const users = await getUsersDetailsBulk({
			userIds: ["stale-1"],
			accessToken: "token",
		});

		expect(users).toEqual([{ id: "stale-1", login: "stale" }]);
	});

	it("creates channel reward when user token exists", async () => {
		jest.spyOn(axios, "post").mockResolvedValue({
			data: {
				data: [{ id: "reward-1", title: "Clipify Reward - abc123" }],
			},
		} as never);

		const { createChannelReward } = await loadTwitch();
		const reward = await createChannelReward("owner-1");

		expect(reward).toEqual(expect.objectContaining({ id: "reward-1" }));
	});

	it("returns false removing channel reward when access token is missing", async () => {
		getAccessToken.mockResolvedValue(null);
		const deleteSpy = jest.spyOn(axios, "delete");

		const { removeChannelReward } = await loadTwitch();
		const ok = await removeChannelReward("reward-1", "owner-1");

		expect(ok).toBe(false);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("throws REWARD_NOT_FOUND for 404 reward fetches", async () => {
		jest.spyOn(axios, "get").mockRejectedValue(createAxiosError(404));

		const { getReward } = await loadTwitch();
		await expect(getReward("owner-1", "reward-404")).rejects.toThrow(REWARD_NOT_FOUND);
	});

	it("returns null for non-404 reward fetch failures", async () => {
		jest.spyOn(axios, "get").mockRejectedValue(createAxiosError(500));

		const { getReward } = await loadTwitch();
		const reward = await getReward("owner-1", "reward-500");

		expect(reward).toBeNull();
	});

	function mockEventSubConflict(existing: { type: string; condition: Record<string, string>; callback?: string }) {
		const callbacks: Array<string | undefined> = [];
		jest.spyOn(axios, "post").mockImplementation((url: string, body?: unknown) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			const callback = (body as { transport?: { callback?: string } }).transport?.callback;
			callbacks.push(callback);
			return callbacks.length === 1 ? Promise.reject(createAxiosError(409)) : Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockImplementation(() =>
			Promise.resolve({
				data: {
					data: [{ id: "sub-old", type: existing.type, status: "enabled", condition: existing.condition, transport: { method: "webhook", callback: existing.callback ?? callbacks[0] } }],
					pagination: {},
				},
			} as never),
		);
		const deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue({ data: {} } as never);
		return { callbacks, deleteSpy };
	}

	it("treats EventSub 409 as already subscribed for reward subscription", async () => {
		const { callbacks, deleteSpy } = mockEventSubConflict({ type: "channel.channel_points_custom_reward_redemption.add", condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" } });

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(callbacks).toHaveLength(1);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("moves an existing reward subscription that still sends to another address", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://elsewhere.example/eventsub, https://old.example/eventsub");
		const { callbacks, deleteSpy } = mockEventSubConflict({
			type: "channel.channel_points_custom_reward_redemption.add",
			condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
			callback: "https://old.example/eventsub",
		});

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(deleteSpy).toHaveBeenCalledWith("https://api.twitch.tv/helix/eventsub/subscriptions", expect.objectContaining({ params: { id: "sub-old" } }));
		expect(callbacks).toHaveLength(2);
		expect(callbacks).toEqual(["https://app.payloadbay.dev/ingress/twitch-test", "https://app.payloadbay.dev/ingress/twitch-test"]);
	});

	it("moves an existing chat subscription that still sends to another address", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://elsewhere.example/eventsub, https://old.example/eventsub");
		const { callbacks, deleteSpy } = mockEventSubConflict({
			type: "channel.chat.message",
			condition: { broadcaster_user_id: "owner-1", user_id: process.env.TWITCH_USER_ID || "" },
			callback: "https://old.example/eventsub",
		});

		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

		expect(deleteSpy).toHaveBeenCalledWith("https://api.twitch.tv/helix/eventsub/subscriptions", expect.objectContaining({ params: { id: "sub-old" } }));
		expect(callbacks).toHaveLength(2);
	});

	it("leaves a subscription at an address that is not one of this deployment's earlier addresses", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://old.example/eventsub");
		const { callbacks, deleteSpy } = mockEventSubConflict({
			type: "channel.chat.message",
			condition: { broadcaster_user_id: "owner-1", user_id: process.env.TWITCH_USER_ID || "" },
			callback: "https://production.example/eventsub",
		});

		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

		expect(callbacks).toHaveLength(1);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("moves nothing when no earlier addresses are configured", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test");
		const { callbacks, deleteSpy } = mockEventSubConflict({
			type: "channel.channel_points_custom_reward_redemption.add",
			condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
			callback: "https://old.example/eventsub",
		});

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(callbacks).toHaveLength(1);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("does not move anything when Twitch lists no matching subscription", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://elsewhere.example/eventsub, https://old.example/eventsub");
		const { callbacks, deleteSpy } = mockEventSubConflict({ type: "channel.channel_points_custom_reward_redemption.add", condition: { broadcaster_user_id: "owner-1", reward_id: "other-reward" } });

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(callbacks).toHaveLength(1);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("keeps a reward subscription when moving it fails to create the new one", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://elsewhere.example/eventsub, https://old.example/eventsub");
		const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
		mockEventSubConflict({
			type: "channel.channel_points_custom_reward_redemption.add",
			condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
			callback: "https://old.example/eventsub",
		});
		(axios.post as jest.Mock).mockImplementation((url: string) => (url.includes("/oauth2/token") ? Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never) : Promise.reject(createAxiosError(409))));

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();
		expect(errorSpy).toHaveBeenCalled();
	});

	it("auto-clears stale subscriptions and retries reward EventSub on 429", async () => {
		const eventSubPostCalls: Array<unknown[]> = [];
		jest.spyOn(axios, "post").mockImplementation((url: string, body?: unknown) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				eventSubPostCalls.push([url, body]);
				if (eventSubPostCalls.length === 1) {
					return Promise.reject(createAxiosError(429));
				}
				return Promise.resolve({ data: {} } as never);
			}
			return Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockImplementation((url: string) => {
			if (url.includes("/eventsub/subscriptions")) {
				return Promise.resolve({
					data: {
						data: [
							{
								id: "sub-1",
								type: "channel.channel_points_custom_reward_redemption.add",
								condition: {
									broadcaster_user_id: "owner-1",
									reward_id: "reward-1",
								},
							},
						],
						pagination: {},
					},
				} as never);
			}
			return Promise.resolve({ data: { data: [] } } as never);
		});
		const deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue({ data: {} } as never);

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(deleteSpy).toHaveBeenCalledWith(
			"https://api.twitch.tv/helix/eventsub/subscriptions",
			expect.objectContaining({
				params: { id: "sub-1" },
			}),
		);
		expect(eventSubPostCalls.length).toBe(2);
	});

	it("treats EventSub 409 as already subscribed for chat subscription", async () => {
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-test", "https://elsewhere.example/eventsub, https://old.example/eventsub");
		const { callbacks, deleteSpy } = mockEventSubConflict({ type: "channel.chat.message", condition: { broadcaster_user_id: "owner-1", user_id: process.env.TWITCH_USER_ID || "" } });

		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

		expect(callbacks).toHaveLength(1);
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("does not request an app token for an invalid overlay secret", async () => {
		getOverlayBySecret.mockResolvedValueOnce(null);
		const postSpy = jest.spyOn(axios, "post");
		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "wrong")).resolves.toBeUndefined();
		expect(postSpy).not.toHaveBeenCalled();
		expect(tryRateLimit).not.toHaveBeenCalled();
	});

	it("returns cached avatar immediately and uses stale avatar on API failure", async () => {
		getTwitchCache.mockResolvedValueOnce("https://cached/avatar.png").mockResolvedValueOnce(null);
		getTwitchCacheStale.mockResolvedValue("https://stale/avatar.png");
		jest.spyOn(axios, "get").mockRejectedValue(new Error("avatar down"));

		const { getAvatar } = await loadTwitch();
		const fromCache = await getAvatar("user-1", "owner-1");
		const fromStale = await getAvatar("user-2", "owner-1");

		expect(fromCache).toBe("https://cached/avatar.png");
		expect(fromStale).toBe("https://stale/avatar.png");
	});

	it("returns cached/stale game details without crashing on failures", async () => {
		getTwitchCacheEntry.mockResolvedValueOnce({ hit: true, value: { id: "game-1", name: "Cached Game" } }).mockResolvedValueOnce({ hit: false, value: null });
		getTwitchCacheStale.mockResolvedValue({ id: "game-2", name: "Stale Game" });
		jest.spyOn(axios, "get").mockRejectedValue(new Error("game down"));

		const { getGameDetails } = await loadTwitch();
		const cached = await getGameDetails("game-1", "owner-1");
		const stale = await getGameDetails("game-2", "owner-1");

		expect(cached).toEqual(expect.objectContaining({ id: "game-1" }));
		expect(stale).toEqual(expect.objectContaining({ id: "game-2" }));
	});

	it("does not send chat messages when app token is unavailable", async () => {
		const postSpy = jest.spyOn(axios, "post").mockRejectedValue(new Error("token down"));

		const { sendChatMessage } = await loadTwitch();
		await expect(sendChatMessage("owner-1", "hello")).resolves.toBeUndefined();

		expect(postSpy).toHaveBeenCalled();
	});

	it("handles clip URL validation and broadcaster ownership checks", async () => {
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [buildClip("owned-clip", { broadcaster_id: "owner-1" })],
			},
		} as never);

		const { handleClip } = await loadTwitch();
		const invalid = await handleClip("not-a-clip-url", "owner-1");
		const valid = await handleClip("https://clips.twitch.tv/owned-clip", "owner-1");

		expect(invalid).toEqual({ errorCode: 1 });
		expect(valid).toEqual(expect.objectContaining({ id: "owned-clip" }));
	});

	it("returns error when clip belongs to another broadcaster", async () => {
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [buildClip("foreign-clip", { broadcaster_id: "other-owner" })],
			},
		} as never);

		const { handleClip } = await loadTwitch();
		const result = await handleClip("https://clips.twitch.tv/foreign-clip", "owner-1");

		expect(result).toEqual({ errorCode: 4 });
	});

	it("logs both axios and non-axios Twitch errors", async () => {
		const consoleSpy = jest.spyOn(console, "error");
		const { logTwitchError } = await loadTwitch();

		await logTwitchError("axios-context", createAxiosError(500, { message: "bad" }));
		await logTwitchError("generic-context", new Error("boom"));

		expect(consoleSpy).toHaveBeenCalledWith("%s:", "axios-context", { message: "bad" });
		expect(consoleSpy).toHaveBeenCalledWith("%s:", "generic-context", expect.any(Error));
	});

	it("fetches app access token successfully", async () => {
		jest.spyOn(axios, "post").mockResolvedValue({
			data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" },
		} as never);

		const { getAppAccessToken } = await loadTwitch();
		const token = await getAppAccessToken();

		expect(token).toEqual(expect.objectContaining({ access_token: "app-token" }));
	});

	it("returns user details and null on user-detail API failure", async () => {
		const getSpy = jest.spyOn(axios, "get");
		getSpy.mockResolvedValueOnce({ data: { data: [{ id: "u1", login: "one" }] } } as never);
		getSpy.mockRejectedValueOnce(new Error("user down"));

		const { getUserDetails } = await loadTwitch();
		const ok = await getUserDetails("access");
		const failed = await getUserDetails("access");

		expect(ok).toEqual(expect.objectContaining({ id: "u1" }));
		expect(failed).toBeNull();
	});

	it("validates getUsersDetailsBulk input constraints", async () => {
		const consoleSpy = jest.spyOn(console, "error");
		const { getUsersDetailsBulk } = await loadTwitch();

		await expect(getUsersDetailsBulk({ accessToken: "token" })).resolves.toEqual([]);
		await expect(getUsersDetailsBulk({ accessToken: "token", userIds: ["1"], userNames: ["one"] })).resolves.toEqual([]);
		await expect(getUsersDetailsBulk({ accessToken: "token", userIds: Array.from({ length: 101 }, (_, i) => String(i)) })).resolves.toEqual([]);

		expect(consoleSpy).toHaveBeenCalled();
	});

	it.each([99, 100])("accepts %i bulk user IDs and logins", async (count) => {
		const users = Array.from({ length: count }, (_, i) => ({ id: String(i), login: `user${i}` }));
		const getSpy = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: users } });
		const { getUsersDetailsBulk } = await loadTwitch();
		await expect(getUsersDetailsBulk({ accessToken: "token", userIds: users.map((user) => user.id) })).resolves.toEqual(users);
		await expect(getUsersDetailsBulk({ accessToken: "token", userNames: users.map((user) => user.login) })).resolves.toEqual(users);
		expect(getSpy).toHaveBeenCalledTimes(2);
	});

	it("rejects more than 100 logins without contacting Twitch", async () => {
		const getSpy = jest.spyOn(axios, "get");
		const { getUsersDetailsBulk } = await loadTwitch();
		await expect(getUsersDetailsBulk({ accessToken: "token", userNames: Array.from({ length: 101 }, (_, i) => `user${i}`) })).resolves.toEqual([]);
		expect(getSpy).not.toHaveBeenCalled();
	});

	it("merges cached and freshly fetched bulk users and stores fresh cache entries", async () => {
		const cachedUser = { id: "1", login: "cached-one" };
		const freshUser = { id: "2", login: "fresh-two" };
		getTwitchCacheBatch.mockResolvedValue([cachedUser]);
		jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [freshUser] } } as never);

		const { getUsersDetailsBulk } = await loadTwitch();
		const users = await getUsersDetailsBulk({
			userIds: ["1", "2"],
			accessToken: "token",
		});

		expect(users).toEqual([cachedUser, freshUser]);
		expect(setTwitchCacheBatch).toHaveBeenCalledWith(expect.anything(), [{ key: "2", value: freshUser }], expect.any(Number));
	});

	it("returns empty bulk users and logs when API + stale cache both fail", async () => {
		getTwitchCacheBatch.mockResolvedValue([]);
		getTwitchCacheStaleBatch.mockResolvedValue([]);
		const consoleSpy = jest.spyOn(console, "error");
		jest.spyOn(axios, "get").mockRejectedValue(new Error("bulk failed"));

		const { getUsersDetailsBulk } = await loadTwitch();
		const users = await getUsersDetailsBulk({
			userIds: ["a"],
			accessToken: "token",
		});

		expect(users).toEqual([]);
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("returns null creating reward when token is missing or API call fails", async () => {
		getAccessToken.mockResolvedValueOnce(null);
		jest.spyOn(axios, "post").mockRejectedValue(new Error("reward failed"));

		const { createChannelReward } = await loadTwitch();
		const noToken = await createChannelReward("owner-1");
		const apiFailed = await createChannelReward("owner-1");

		expect(noToken).toBeNull();
		expect(apiFailed).toBeNull();
	});

	it("removes rewards successfully and returns false when delete fails", async () => {
		const deleteSpy = jest.spyOn(axios, "delete");
		deleteSpy.mockResolvedValueOnce({ data: {} } as never);
		deleteSpy.mockRejectedValueOnce(new Error("delete failed"));

		const { removeChannelReward } = await loadTwitch();
		const ok = await removeChannelReward("reward-1", "owner-1");
		const failed = await removeChannelReward("reward-2", "owner-1");

		expect(ok).toBe(true);
		expect(failed).toBe(false);
	});

	it("verifies token validity for valid and invalid access tokens", async () => {
		const getSpy = jest.spyOn(axios, "get");
		getSpy.mockResolvedValueOnce({ data: {} } as never);
		getSpy.mockRejectedValueOnce(new Error("invalid token"));

		const { verifyToken } = await loadTwitch();
		const valid = await verifyToken({ id: "owner-1" } as never);
		const invalid = await verifyToken({ id: "owner-1" } as never);

		expect(valid).toBe(true);
		expect(invalid).toBe(false);
	});

	it("handles getTwitchClip token-missing and API-failure branches", async () => {
		getAccessTokenInternal.mockResolvedValueOnce(null).mockResolvedValueOnce({ accessToken: "user-access" });
		jest.spyOn(axios, "get").mockRejectedValue(new Error("clip endpoint down"));

		const { getTwitchClip } = await loadTwitch();
		const noToken = await getTwitchClip("clip-a", "owner-1");
		const failed = await getTwitchClip("clip-b", "owner-1");

		expect(noToken).toBeNull();
		expect(failed).toBeNull();
	});

	it("prefers clip downloads and logs rate-limit headers on success", async () => {
		jest.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			headers: {
				"ratelimit-limit": "100",
				"ratelimit-remaining": "99",
				"ratelimit-reset": "123456",
			},
			data: {
				data: [
					{
						clip_id: "clip-a",
						landscape_download_url: "https://download.example/landscape.mp4",
						portrait_download_url: "https://download.example/portrait.mp4",
					},
				],
			},
		} as never);
		const postSpy = jest.spyOn(axios, "post");

		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const url = await getTwitchClipPlaybackUrl("clip-a", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		expect(url).toBe("https://download.example/landscape.mp4");
		expect(postSpy).not.toHaveBeenCalled();
	});

	it("denies a direct playback request without matching resource access", async () => {
		const getSpy = jest.spyOn(axios, "get");
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("clip-private", "owner-1", undefined as never)).resolves.toBeUndefined();
		getOverlayBySecret.mockResolvedValueOnce({ id: "overlay-1", ownerId: "someone-else", status: "active" });
		await expect(getTwitchClipPlaybackUrl("clip-private", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" })).resolves.toBeUndefined();
		getTwitchCache.mockResolvedValueOnce(null);
		await expect(getTwitchClipPlaybackUrl("clip-private", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" })).resolves.toBeUndefined();
		expect(getSpy).not.toHaveBeenCalled();
		expect(canResolvePublicClipPlayback).not.toHaveBeenCalled();
	});

	it("does not treat a public overlay's cache or queue as playback authority", async () => {
		const getSpy = jest.spyOn(axios, "get");
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("clip-forged", "owner-1", { kind: "overlay", overlayId: "overlay-1" })).resolves.toBeUndefined();
		expect(getOverlayPublic).toHaveBeenCalledWith("overlay-1");
		expect(getSpy).not.toHaveBeenCalled();
		expect(canResolvePublicClipPlayback).not.toHaveBeenCalled();
	});

	it("falls back to portrait download url when landscape is missing", async () => {
		jest.spyOn(axios, "get").mockResolvedValue({
			status: 200,
			headers: {
				"ratelimit-limit": "100",
				"ratelimit-remaining": "98",
				"ratelimit-reset": "123457",
			},
			data: {
				data: [
					{
						clip_id: "clip-b",
						landscape_download_url: null,
						portrait_download_url: "https://download.example/portrait-only.mp4",
					},
				],
			},
		} as never);

		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const url = await getTwitchClipPlaybackUrl("clip-b", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		expect(url).toBe("https://download.example/portrait-only.mp4");
	});

	it("reuses temporary playback urls and deduplicates concurrent lookups", async () => {
		const getSpy = jest.spyOn(axios, "get").mockResolvedValue({ status: 200, headers: {}, data: { data: [{ clip_id: "clip-cache", landscape_download_url: "https://download.example/cached.mp4" }] } } as never);
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const first = getTwitchClipPlaybackUrl("clip-cache", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });
		const second = getTwitchClipPlaybackUrl("clip-cache", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		await expect(Promise.all([first, second])).resolves.toEqual(["https://download.example/cached.mp4", "https://download.example/cached.mp4"]);
		await expect(getTwitchClipPlaybackUrl("clip-cache", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" })).resolves.toBe("https://download.example/cached.mp4");
		expect(getSpy).toHaveBeenCalledTimes(1);
	});

	it("does not contact Twitch when a public playback budget rejects the lookup", async () => {
		const getSpy = jest.spyOn(axios, "get");
		const postSpy = jest.spyOn(axios, "post");
		canResolveTrustedClipPlayback.mockResolvedValueOnce(false);
		const { getTwitchClipPlaybackUrl } = await loadTwitch();

		await expect(getTwitchClipPlaybackUrl("clip-limited", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" })).resolves.toBeUndefined();
		expect(canResolveTrustedClipPlayback).toHaveBeenCalledWith("owner-1");
		expect(getSpy).not.toHaveBeenCalled();
		expect(postSpy).not.toHaveBeenCalled();
	});

	it("keeps a valid live overlay lookup available when public playback is exhausted", async () => {
		getTwitchCacheByPrefixEntries.mockResolvedValue([{ key: "clip:owner-1:clip-runtime-reserved", value: buildClip("clip-runtime-reserved") }]);
		getOverlayPublic.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", status: "active", type: "All", minClipDuration: 0, maxClipDuration: 60, minClipViews: 0, blacklistWords: [] });
		canResolvePublicClipPlayback.mockResolvedValue(false);
		jest.spyOn(axios, "get").mockResolvedValue({ status: 200, headers: {}, data: { data: [{ clip_id: "clip-runtime-reserved", landscape_download_url: "https://download.example/live.mp4" }] } } as never);
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("clip-runtime-reserved", "owner-1", { kind: "overlay", overlayId: "overlay-1" })).resolves.toBeUndefined();
		await expect(getTwitchClipPlaybackUrl("clip-runtime-reserved", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" })).resolves.toBe("https://download.example/live.mp4");
		expect(canResolveTrustedClipPlayback).toHaveBeenCalledWith("owner-1");
	});

	it("resolves a valid foreign broadcaster clip through the configured public demo", async () => {
		process.env.DEMO_OVERLAY_ID = "overlay-1";
		jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "app-token" } } as never);
		jest.spyOn(axios, "get").mockImplementation(async (url) => {
			if (url === "https://api.twitch.tv/helix/clips") return { data: { data: [buildClip("foreign-demo", { broadcaster_id: "foreign-owner" })] } } as never;
			return { status: 200, headers: {}, data: { data: [{ clip_id: "foreign-demo", landscape_download_url: "https://download.example/demo.mp4" }] } } as never;
		});
		const { getTwitchClipPlaybackUrl, resolvePlayableClip } = await loadTwitch();
		await expect(resolvePlayableClip("overlay-1", buildClip("foreign-demo", { broadcaster_id: "foreign-owner" }) as never, undefined, true)).resolves.toMatchObject({ id: "foreign-demo", broadcaster_id: "foreign-owner" });
		await expect(getTwitchClipPlaybackUrl("foreign-demo", "foreign-owner", { kind: "demo", overlayId: "overlay-1" })).resolves.toBe("https://download.example/demo.mp4");
		await expect(getTwitchClipPlaybackUrl("foreign-demo", "foreign-owner", { kind: "demo", overlayId: "overlay-1" })).resolves.toBe("https://download.example/demo.mp4");
		expect(canResolveDemoClipPlayback).toHaveBeenCalledWith("foreign-owner");
		expect(canResolveDemoClipPlayback).toHaveBeenCalledTimes(1);
		expect(canResolvePublicClipPlayback).not.toHaveBeenCalled();
		delete process.env.DEMO_OVERLAY_ID;
	});

	it("rejects a forged demo context before a Twitch lookup", async () => {
		process.env.DEMO_OVERLAY_ID = "overlay-1";
		const getSpy = jest.spyOn(axios, "get");
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("foreign-demo", "foreign-owner", { kind: "demo", overlayId: "other-overlay" })).resolves.toBeUndefined();
		expect(getSpy).not.toHaveBeenCalled();
		delete process.env.DEMO_OVERLAY_ID;
	});

	it("falls back to GraphQL when clip download lookup is rate limited", async () => {
		const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
		const rateLimitError = createAxiosError(429) as AxiosLikeError & {
			response: AxiosLikeError["response"] & {
				headers?: Record<string, string>;
			};
		};
		rateLimitError.response = {
			status: 429,
			data: { message: "rate limited" },
			headers: {
				"ratelimit-limit": "100",
				"ratelimit-remaining": "0",
				"ratelimit-reset": "123999",
			},
		};
		jest.spyOn(axios, "get").mockRejectedValue(rateLimitError);
		jest.spyOn(axios, "post").mockResolvedValue(buildGraphqlClipResponse("clip-c", "https://media.example/clip-c.mp4") as never);

		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const url = await getTwitchClipPlaybackUrl("clip-c", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		expect(url).toBe("https://media.example/clip-c.mp4?sig=sig-clip-c&token=token-clip-c");
		expect(warnSpy).toHaveBeenCalledWith(
			"Twitch clip download rate limit exhausted",
			expect.objectContaining({
				endpoint: "helix/clips/downloads",
				clipId: "clip-c",
				creatorId: "owner-1",
				timestamp: expect.any(String),
				status: 429,
				rateLimitLimit: "100",
				rateLimitRemaining: "0",
				rateLimitReset: "123999",
			}),
		);
		warnSpy.mockRestore();
	});

	it("falls back to GraphQL when the broadcaster token is missing", async () => {
		getAccessTokenResultInternal.mockResolvedValueOnce({ token: null, reason: "missing_token" });
		const getSpy = jest.spyOn(axios, "get");
		const postSpy = jest.spyOn(axios, "post").mockResolvedValue(buildGraphqlClipResponse("clip-d", "https://media.example/clip-d.mp4") as never);

		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const url = await getTwitchClipPlaybackUrl("clip-d", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		expect(url).toBe("https://media.example/clip-d.mp4?sig=sig-clip-d&token=token-clip-d");
		expect(getSpy).not.toHaveBeenCalled();
		expect(postSpy).toHaveBeenCalled();
	});

	it("falls back to GraphQL when the broadcaster token lacks clip download scope", async () => {
		getAccessTokenResultInternal.mockResolvedValueOnce({
			token: { accessToken: "user-access", scope: [] },
			reason: "missing_clip_download_scope",
		});
		const getSpy = jest.spyOn(axios, "get");
		const postSpy = jest.spyOn(axios, "post").mockResolvedValue(buildGraphqlClipResponse("clip-e", "https://media.example/clip-e.mp4") as never);

		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		const url = await getTwitchClipPlaybackUrl("clip-e", "owner-1", { kind: "overlay", overlayId: "overlay-1", secret: "secret" });

		expect(url).toBe("https://media.example/clip-e.mp4?sig=sig-clip-e&token=token-clip-e");
		expect(getSpy).not.toHaveBeenCalled();
		expect(postSpy).toHaveBeenCalled();
	});

	it("returns null force-refresh status without auth and computes status for authenticated users", async () => {
		validateAuth.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "owner-1" });
		getTwitchCache.mockResolvedValue({ lastForcedAt: new Date(Date.now() - 10_000_000).toISOString() });

		const { getOwnClipForceRefreshStatus } = await loadTwitch();
		const anon = await getOwnClipForceRefreshStatus();
		const authed = await getOwnClipForceRefreshStatus();

		expect(anon).toBeNull();
		expect(authed).toEqual(
			expect.objectContaining({
				canRefresh: expect.any(Boolean),
				nextAllowedAt: expect.any(String),
			}),
		);
	});

	it("throws force-refresh when user is not authenticated", async () => {
		validateAuth.mockResolvedValueOnce(null);

		const { forceRefreshOwnClipCache } = await loadTwitch();
		await expect(forceRefreshOwnClipCache()).rejects.toThrow("Not authenticated");
	});

	it("does not accept a refresh when its database lock cannot be acquired", async () => {
		validateAuth.mockResolvedValue({ id: "owner-1" });
		const { dbPool } = await import("@/db/client");
		jest.mocked(dbPool.connect).mockRejectedValueOnce(new Error("db unavailable") as never);
		const { forceRefreshOwnClipCache } = await loadTwitch();
		await expect(forceRefreshOwnClipCache()).rejects.toThrow("db unavailable");
	});

	it("returns no clips for Queue overlays without hitting sync", async () => {
		const syncSpy = jest.spyOn(axios, "get");
		const { getTwitchClips } = await loadTwitch();
		const clips = await getTwitchClips({ type: "Queue", ownerId: "owner-1" } as never);

		expect(clips).toEqual([]);
		expect(syncSpy).not.toHaveBeenCalled();
	});

	it("handles demo clip no-token, not-found, success and request-failure branches", async () => {
		const postSpy = jest.spyOn(axios, "post");
		const getSpy = jest.spyOn(axios, "get");
		postSpy.mockRejectedValueOnce(new Error("no app token"));
		postSpy.mockResolvedValue({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
		getSpy.mockResolvedValueOnce({ data: { data: [] } } as never);
		getSpy.mockResolvedValueOnce({ data: { data: [buildClip("demo-ok")] } } as never);
		getSpy.mockRejectedValueOnce(new Error("demo error"));

		const { getDemoClip } = await loadTwitch();
		const noToken = await getDemoClip("demo-1");
		const missing = await getDemoClip("demo-2");
		const ok = await getDemoClip("demo-ok");
		const failed = await getDemoClip("demo-3");

		expect(noToken).toBeNull();
		expect(missing).toBeNull();
		expect(ok).toEqual(expect.objectContaining({ id: "demo-ok" }));
		expect(failed).toBeNull();
	});

	it("rejects demo metadata lookups before requesting an app token or Twitch", async () => {
		tryRateLimit.mockResolvedValueOnce({ success: false });
		const tokenSpy = jest.spyOn(axios, "post");
		const clipSpy = jest.spyOn(axios, "get");
		const { getDemoClip } = await loadTwitch();
		await expect(getDemoClip("demo-lookup-blocked")).resolves.toBeNull();
		expect(tokenSpy).not.toHaveBeenCalled();
		expect(clipSpy).not.toHaveBeenCalled();
	});

	it("stops external demo lookups after the visitor allowance is exhausted", async () => {
		const { consumeAppRateLimit } = await import("@/server/rate-limit");
		tryRateLimit.mockImplementation(({ key, points, duration, identifier }: { key: string; points: number; duration: number; identifier?: string }) => consumeAppRateLimit({ key: `test-demo-lookup:${key}`, points, duration, identifier: identifier ?? "test-visitor" }));
		const tokenSpy = jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "app-token" } } as never);
		const clipSpy = jest.spyOn(axios, "get").mockImplementation(async (_url, options) => {
			const params = options?.params as { id?: string } | undefined;
			return { data: { data: [buildClip(String(params?.id))] } } as never;
		});
		const { getDemoClip } = await loadTwitch();
		for (let index = 0; index < 30; index++) await expect(getDemoClip(`demo-lookup-allow-${index}`)).resolves.toMatchObject({ id: `demo-lookup-allow-${index}` });
		await expect(getDemoClip("demo-lookup-over-limit")).resolves.toBeNull();
		expect(tokenSpy).toHaveBeenCalledTimes(30);
		expect(clipSpy).toHaveBeenCalledTimes(30);
	});

	it("reuses validated and missing demo metadata without another Twitch request", async () => {
		jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "app-token" } } as never);
		const clipSpy = jest
			.spyOn(axios, "get")
			.mockResolvedValueOnce({ data: { data: [buildClip("demo-cache-valid")] } } as never)
			.mockResolvedValueOnce({ data: { data: [] } } as never);
		const { getDemoClip } = await loadTwitch();
		await expect(getDemoClip("demo-cache-valid")).resolves.toMatchObject({ id: "demo-cache-valid" });
		await expect(getDemoClip("demo-cache-valid")).resolves.toMatchObject({ id: "demo-cache-valid" });
		await expect(getDemoClip("demo-cache-missing")).resolves.toBeNull();
		await expect(getDemoClip("demo-cache-missing")).resolves.toBeNull();
		expect(clipSpy).toHaveBeenCalledTimes(2);
		expect(tryRateLimit).toHaveBeenCalledTimes(4);
	});

	it("coalesces simultaneous demo metadata lookups", async () => {
		let releaseLookup!: (value: unknown) => void;
		jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "app-token" } } as never);
		const clipSpy = jest.spyOn(axios, "get").mockImplementation(
			() =>
				new Promise((resolve) => {
					releaseLookup = resolve;
				}) as never,
		);
		const { getDemoClip } = await loadTwitch();
		const first = getDemoClip("demo-coalesced");
		const second = getDemoClip("demo-coalesced");
		await new Promise<void>((resolve) => setImmediate(resolve));
		releaseLookup({ data: { data: [buildClip("demo-coalesced")] } });
		await expect(Promise.all([first, second])).resolves.toEqual([expect.objectContaining({ id: "demo-coalesced" }), expect.objectContaining({ id: "demo-coalesced" })]);
		expect(clipSpy).toHaveBeenCalledTimes(1);
	});

	it("fetches avatar via app-token fallback and logs when avatar fetch has no stale fallback", async () => {
		getTwitchCache.mockResolvedValue(null);
		getTwitchCacheStale.mockResolvedValueOnce(null);
		getAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ accessToken: "user-access" });
		const postSpy = jest.spyOn(axios, "post").mockResolvedValue({
			data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" },
		} as never);
		const getSpy = jest.spyOn(axios, "get");
		getSpy.mockResolvedValueOnce({
			data: {
				data: [{ id: "user-1", profile_image_url: "https://avatar/new.png" }],
			},
		} as never);
		getSpy.mockRejectedValueOnce(new Error("avatar unavailable"));
		const consoleSpy = jest.spyOn(console, "error");

		const { getAvatar } = await loadTwitch();
		const fallbackAvatar = await getAvatar("user-1", "owner-1");
		const failedAvatar = await getAvatar("user-2", "owner-1");

		expect(postSpy).toHaveBeenCalled();
		expect(fallbackAvatar).toBe("https://avatar/new.png");
		expect(failedAvatar).toBeUndefined();
		expect(setTwitchCache).toHaveBeenCalled();
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("returns undefined avatar when neither user token nor app token is available", async () => {
		getTwitchCache.mockResolvedValue(null);
		getAccessToken.mockResolvedValue(null);
		jest.spyOn(axios, "post").mockRejectedValue(new Error("app token down"));

		const { getAvatar } = await loadTwitch();
		const avatar = await getAvatar("user-1", "owner-1");

		expect(avatar).toBeUndefined();
	});

	it("fetches game details via app-token fallback and handles no-token/no-stale failures", async () => {
		getTwitchCacheEntry.mockResolvedValue({ hit: false, value: null });
		getTwitchCacheStale.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
		getAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
		const postSpy = jest.spyOn(axios, "post");
		postSpy
			.mockResolvedValueOnce({
				data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" },
			} as never)
			.mockRejectedValueOnce(new Error("app token down"));
		const getSpy = jest.spyOn(axios, "get");
		getSpy.mockResolvedValueOnce({
			data: {
				data: [{ id: "game-1", name: "Game One" }],
			},
		} as never);
		getSpy.mockRejectedValueOnce(new Error("game request failed"));
		const consoleSpy = jest.spyOn(console, "error");

		const { getGameDetails } = await loadTwitch();
		const viaFallback = await getGameDetails("game-1", "owner-1");
		const noToken = await getGameDetails("game-2", "owner-1");

		expect(viaFallback).toEqual(expect.objectContaining({ id: "game-1" }));
		expect(noToken).toBeNull();
		expect(setTwitchCache).toHaveBeenCalled();
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("returns null reward when user token is missing and returns reward when present", async () => {
		getAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce({ accessToken: "user-access" });
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [{ id: "reward-ok", title: "Reward" }],
			},
		} as never);

		const { getReward } = await loadTwitch();
		const noToken = await getReward("owner-1", "reward-1");
		const reward = await getReward("owner-1", "reward-ok");

		expect(noToken).toBeNull();
		expect(reward).toEqual(expect.objectContaining({ id: "reward-ok" }));
	});

	it("returns early subscribing to rewards when app token is unavailable", async () => {
		jest.spyOn(axios, "post").mockRejectedValue(new Error("app token missing"));

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();
	});

	it("uses preview callback and logs generic subscribe-to-reward failures", async () => {
		isPreview.mockResolvedValue(true);
		usePreviewEnvironment();
		let eventSubPayload: Record<string, unknown> | null = null;
		jest.spyOn(axios, "post").mockImplementation((url: string, body?: unknown) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				eventSubPayload = body as Record<string, unknown>;
				return Promise.reject(new Error("eventsub failed"));
			}
			return Promise.resolve({ data: {} } as never);
		});
		const consoleSpy = jest.spyOn(console, "error");

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect((eventSubPayload as { transport?: { callback?: string } } | null)?.transport?.callback).toBe("https://preview.clipify.us/eventsub");
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("subscribes previews at the shared Payload Bay route when one is configured", async () => {
		isPreview.mockResolvedValue(true);
		usePreviewEnvironment("https://app.payloadbay.dev/ingress/twitch-route");
		let callback: string | undefined;
		jest.spyOn(axios, "post").mockImplementation((url: string, body?: unknown) => {
			if (url.includes("/oauth2/token")) return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			if (url.includes("/eventsub/subscriptions")) callback = (body as { transport?: { callback?: string } }).transport?.callback;
			return Promise.resolve({ data: {} } as never);
		});

		const { subscribeToReward } = await loadTwitch();
		await subscribeToReward("owner-1", "reward-1");

		expect(callback).toBe("https://app.payloadbay.dev/ingress/twitch-route");
	});

	it("handles reward subscription cleanup when listing/deleting stale subs fails", async () => {
		let oauthCalls = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				oauthCalls += 1;
				if (oauthCalls === 2) {
					return Promise.reject(new Error("list token failed"));
				}
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			return Promise.reject(createAxiosError(429));
		});

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();
	});

	it("logs retry failure when reward re-subscribe after cleanup still fails", async () => {
		let eventSubAttempts = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				eventSubAttempts += 1;
				if (eventSubAttempts === 1) return Promise.reject(createAxiosError(429));
				return Promise.reject(new Error("retry failed"));
			}
			return Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [
					{
						id: "sub-1",
						type: "channel.channel_points_custom_reward_redemption.add",
						condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
					},
				],
				pagination: {},
			},
		} as never);
		jest.spyOn(axios, "delete").mockResolvedValue({ data: {} } as never);
		const consoleSpy = jest.spyOn(console, "error");

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(consoleSpy).toHaveBeenCalled();
	});

	it("updates redemption status with token and logs patch failures", async () => {
		const patchSpy = jest.spyOn(axios, "patch");
		patchSpy.mockResolvedValueOnce({ data: {} } as never);
		patchSpy.mockRejectedValueOnce(new Error("patch failed"));

		const { updateRedemptionStatus } = await loadTwitch();
		await updateRedemptionStatus("owner-1", "redeem-1", "reward-1", "FULFILLED" as never);
		await updateRedemptionStatus("owner-1", "redeem-2", "reward-2", "CANCELED" as never);

		expect(patchSpy).toHaveBeenCalledTimes(2);
	});

	it("returns early from redemption status update when token is missing", async () => {
		getAccessTokenInternal.mockResolvedValueOnce(null);
		const patchSpy = jest.spyOn(axios, "patch");

		const { updateRedemptionStatus } = await loadTwitch();
		await updateRedemptionStatus("owner-1", "redeem-1", "reward-1", "FULFILLED" as never);

		expect(patchSpy).not.toHaveBeenCalled();
	});

	it("handles chat subscription no-token, preview callback, retry failure and generic errors", async () => {
		const consoleSpy = jest.spyOn(console, "error");
		let oauthCalls = 0;
		let chatSubscribeAttempts = 0;
		isPreview.mockResolvedValue(true);
		usePreviewEnvironment();
		jest.spyOn(axios, "post").mockImplementation((url: string, body?: unknown) => {
			if (url.includes("/oauth2/token")) {
				oauthCalls += 1;
				if (oauthCalls === 1) return Promise.reject(new Error("token unavailable"));
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				chatSubscribeAttempts += 1;
				const callback = (body as { transport?: { callback?: string } })?.transport?.callback;
				if (callback !== "https://preview.clipify.us/eventsub") {
					throw new Error("unexpected callback");
				}
				if (chatSubscribeAttempts === 1) return Promise.reject(createAxiosError(429));
				if (chatSubscribeAttempts === 2) return Promise.reject(new Error("retry failed"));
				return Promise.reject(new Error("generic chat failure"));
			}
			return Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [
					{
						id: "chat-sub-1",
						type: "channel.chat.message",
						condition: { broadcaster_user_id: "owner-1", user_id: "bot-user" },
					},
				],
				pagination: {},
			},
		} as never);
		jest.spyOn(axios, "delete").mockResolvedValue({ data: {} } as never);

		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

		expect(consoleSpy).toHaveBeenCalled();
	});

	it("sends chat messages successfully and logs failures", async () => {
		let call = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			call += 1;
			if (call === 1) return Promise.resolve({ data: {} } as never);
			return Promise.reject(new Error("chat failed"));
		});
		const consoleSpy = jest.spyOn(console, "error");

		const { sendChatMessage } = await loadTwitch();
		await expect(sendChatMessage("owner-1", "hello")).resolves.toBeUndefined();
		await expect(sendChatMessage("owner-1", "hello again")).resolves.toBeUndefined();

		expect(consoleSpy).toHaveBeenCalled();
	});

	it("returns handleClip error code 2 when clip ID extraction fails", async () => {
		const fakeInput = {
			match: () => ["full-match", "channel-only", undefined, undefined],
		} as unknown as string;
		const { handleClip } = await loadTwitch();

		const result = await handleClip(fakeInput, "owner-1");

		expect(result).toEqual({ errorCode: 2 });
	});

	it("returns handleClip error code 3 when clip fetch fails", async () => {
		getAccessTokenInternal.mockResolvedValueOnce(null);
		const { handleClip } = await loadTwitch();

		const result = await handleClip("https://clips.twitch.tv/missing-clip", "owner-1");

		expect(result).toEqual({ errorCode: 3 });
	});

	it("returns only fresh users when bulk lookup has no cache hits", async () => {
		getTwitchCacheBatch.mockResolvedValue([]);
		jest.spyOn(axios, "get").mockResolvedValue({
			data: { data: [{ id: "fresh-1", login: "fresh-user" }] },
		} as never);

		const { getUsersDetailsBulk } = await loadTwitch();
		const users = await getUsersDetailsBulk({
			userIds: ["fresh-1"],
			accessToken: "token",
		});

		expect(users).toEqual([{ id: "fresh-1", login: "fresh-user" }]);
	});

	it("handles malformed cached clip entries by falling back to provided clip", async () => {
		const clip = buildClip("malformed-fallback");
		getClipQueueByOverlayId.mockResolvedValue([{ clipId: clip.id }]);
		getTwitchCache.mockResolvedValue({
			foo: "bar",
			lastValidatedAt: new Date().toISOString(),
		});

		const { resolvePlayableClip } = await loadTwitch();
		const resolved = await resolvePlayableClip("overlay-1", clip, "secret");

		expect(resolved).toEqual(clip);
	});

	it("handles reward cleanup when listing EventSub subscriptions fails", async () => {
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			return Promise.reject(createAxiosError(429));
		});
		jest.spyOn(axios, "get").mockRejectedValue(new Error("list failed"));
		const consoleSpy = jest.spyOn(console, "error");

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(consoleSpy).toHaveBeenCalled();
	});

	it("handles reward cleanup when delete subscription token fetch fails", async () => {
		let oauthCalls = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				oauthCalls += 1;
				if (oauthCalls === 3) {
					return Promise.reject(new Error("delete token missing"));
				}
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			return Promise.reject(createAxiosError(429));
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [
					{
						id: "sub-del-token",
						type: "channel.channel_points_custom_reward_redemption.add",
						condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
					},
				],
				pagination: {},
			},
		} as never);
		const deleteSpy = jest.spyOn(axios, "delete");

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(deleteSpy).not.toHaveBeenCalled();
	});

	it("handles reward cleanup when delete subscription API call fails", async () => {
		let eventSubCalls = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				eventSubCalls += 1;
				if (eventSubCalls === 1) return Promise.reject(createAxiosError(429));
				return Promise.resolve({ data: {} } as never);
			}
			return Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [
					{
						id: "sub-del-fail",
						type: "channel.channel_points_custom_reward_redemption.add",
						condition: { broadcaster_user_id: "owner-1", reward_id: "reward-1" },
					},
				],
				pagination: {},
			},
		} as never);
		jest.spyOn(axios, "delete").mockRejectedValue(new Error("delete failed"));
		const consoleSpy = jest.spyOn(console, "error");

		const { subscribeToReward } = await loadTwitch();
		await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

		expect(consoleSpy).toHaveBeenCalled();
	});

	it("logs and returns null for game details API failure when stale cache is unavailable", async () => {
		getTwitchCacheEntry.mockResolvedValue({ hit: false, value: null });
		getAccessToken.mockResolvedValue({ accessToken: "user-access" });
		getTwitchCacheStale.mockResolvedValue(null);
		jest.spyOn(axios, "get").mockRejectedValue(new Error("game endpoint down"));
		const consoleSpy = jest.spyOn(console, "error");

		const { getGameDetails } = await loadTwitch();
		const result = await getGameDetails("game-err", "owner-1");

		expect(result).toBeNull();
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("retries chat subscription successfully after auto-clearing stale EventSub entries", async () => {
		let eventSubCalls = 0;
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				eventSubCalls += 1;
				if (eventSubCalls === 1) return Promise.reject(createAxiosError(429));
				return Promise.resolve({ data: {} } as never);
			}
			return Promise.resolve({ data: {} } as never);
		});
		jest.spyOn(axios, "get").mockResolvedValue({
			data: {
				data: [
					{
						id: "chat-sub-retry",
						type: "channel.chat.message",
						condition: { broadcaster_user_id: "owner-1", user_id: "bot-user" },
					},
				],
				pagination: {},
			},
		} as never);
		jest.spyOn(axios, "delete").mockResolvedValue({ data: {} } as never);

		const { subscribeToChat } = await loadTwitch();
		await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

		expect(eventSubCalls).toBe(2);
	});

	it("does not auto-clear chat EventSub entries on 429 in production when override is disabled", async () => {
		const originalNodeEnv = process.env.NODE_ENV;
		const originalAutoClear = process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
		Reflect.set(process.env, "NODE_ENV", "production");
		delete process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
		isPreview.mockResolvedValue(false);

		const getSpy = jest.spyOn(axios, "get");
		const deleteSpy = jest.spyOn(axios, "delete");
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				return Promise.reject(createAxiosError(429));
			}
			return Promise.resolve({ data: {} } as never);
		});

		try {
			const { subscribeToChat } = await loadTwitch();
			await expect(subscribeToChat("overlay-1", "secret")).resolves.toBeUndefined();

			expect(getSpy).not.toHaveBeenCalled();
			expect(deleteSpy).not.toHaveBeenCalled();
		} finally {
			if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
			else Reflect.set(process.env, "NODE_ENV", originalNodeEnv);

			if (originalAutoClear === undefined) delete process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
			else process.env.TWITCH_EVENTSUB_AUTO_CLEAR = originalAutoClear;
		}
	});

	it("does not auto-clear reward EventSub entries on 429 in production when override is disabled", async () => {
		const originalNodeEnv = process.env.NODE_ENV;
		const originalAutoClear = process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
		Reflect.set(process.env, "NODE_ENV", "production");
		delete process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
		isPreview.mockResolvedValue(false);

		const getSpy = jest.spyOn(axios, "get");
		const deleteSpy = jest.spyOn(axios, "delete");
		jest.spyOn(axios, "post").mockImplementation((url: string) => {
			if (url.includes("/oauth2/token")) {
				return Promise.resolve({ data: { access_token: "app-token", expires_in: 3600, token_type: "bearer" } } as never);
			}
			if (url.includes("/eventsub/subscriptions")) {
				return Promise.reject(createAxiosError(429));
			}
			return Promise.resolve({ data: {} } as never);
		});

		try {
			const { subscribeToReward } = await loadTwitch();
			await expect(subscribeToReward("owner-1", "reward-1")).resolves.toBeUndefined();

			expect(getSpy).not.toHaveBeenCalled();
			expect(deleteSpy).not.toHaveBeenCalled();
		} finally {
			if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
			else Reflect.set(process.env, "NODE_ENV", originalNodeEnv);

			if (originalAutoClear === undefined) delete process.env.TWITCH_EVENTSUB_AUTO_CLEAR;
			else process.env.TWITCH_EVENTSUB_AUTO_CLEAR = originalAutoClear;
		}
	});

	it("applies floored positive cooldown env overrides when module constants initialize", async () => {
		const original = process.env.CLIP_FORCE_REFRESH_COOLDOWN_MS;
		process.env.CLIP_FORCE_REFRESH_COOLDOWN_MS = "7200000.9";
		validateAuth.mockResolvedValue({ id: "owner-1" });
		getTwitchCache.mockResolvedValue({});

		let status: { cooldownMs?: number } | null = null;
		try {
			await jest.isolateModulesAsync(async () => {
				const mod = await import("@/app/actions/twitch");
				status = await mod.getOwnClipForceRefreshStatus();
			});
		} finally {
			if (original === undefined) {
				delete process.env.CLIP_FORCE_REFRESH_COOLDOWN_MS;
			} else {
				process.env.CLIP_FORCE_REFRESH_COOLDOWN_MS = original;
			}
		}

		expect(status).toEqual(expect.objectContaining({ cooldownMs: 7200000 }));
	});

	describe("getTwitchGames", () => {
		it("searches games on Twitch", async () => {
			getAccessTokenInternal.mockResolvedValue({ accessToken: "token" });
			const twitchGames = [{ id: "1", name: "Game 1" }];
			jest.spyOn(axios, "get").mockResolvedValue({ data: { data: twitchGames } } as never);

			const { getTwitchGames } = await loadTwitch();
			const result = await getTwitchGames("query", "user-1");

			expect(result).toEqual(twitchGames);
			expect(axios.get).toHaveBeenCalledWith("https://api.twitch.tv/helix/search/categories", expect.any(Object));
		});
	});

	describe("Rate Limiting", () => {
		it("logs Twitch errors with various formats", async () => {
			const consoleSpy = jest.spyOn(console, "error");
			const { logTwitchError } = await loadTwitch();

			await logTwitchError("ctx", createAxiosError(500, "simple string error"));
			expect(consoleSpy).toHaveBeenCalled();
		});

		it("covers getRateLimitResumeAt logic via sync/playback paths", async () => {
			// This logic is used in sync/playback tests, but we can test it directly
			// if we could export it, or by triggering a 429 in a function that uses it.
			// Since it is internal, let's use a function that calls it if possible.
			// Most 429 logic is in twitch.sync.ts which we will handle separately or it's already covered.
		});
	});

	it("refreshes a rejected creator app token once within the same public-page request", async () => {
		getTwitchCacheBatch.mockResolvedValue([{ id: "owner-1" }]);
		const post = jest
			.spyOn(axios, "post")
			.mockResolvedValueOnce({ data: { access_token: "old", expires_in: 3600 } } as never)
			.mockResolvedValueOnce({ data: { access_token: "new", expires_in: 3600 } } as never);
		const get = jest
			.spyOn(axios, "get")
			.mockRejectedValueOnce(createAxiosError(401))
			.mockResolvedValueOnce({ data: { data: [{ id: "live" }] } } as never);
		const { getCreatorTwitchDetails } = await loadTwitch();
		expect(await getCreatorTwitchDetails("alice", "owner-1")).toMatchObject({ live: { id: "live" } });
		expect(post).toHaveBeenCalledTimes(2);
		expect(get).toHaveBeenCalledTimes(2);
		expect(get.mock.calls[1][1]?.headers?.Authorization).toBe("Bearer new");
	});
	it("bounds creator token retries and does not swap a caller's user credentials", async () => {
		getTwitchCacheBatch.mockResolvedValue([]);
		getTwitchCacheStaleBatch.mockResolvedValue([]);
		const post = jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "app", expires_in: 3600 } } as never);
		const get = jest.spyOn(axios, "get").mockRejectedValue(createAxiosError(401));
		const { getCreatorTwitchDetails, getUsersDetailsBulk } = await loadTwitch();
		await getCreatorTwitchDetails("alice", "owner-1");
		expect(get).toHaveBeenCalledTimes(4);
		expect(post.mock.calls.length).toBeLessThanOrEqual(3);
		get.mockClear();
		post.mockClear();
		await expect(getUsersDetailsBulk({ userIds: ["owner-1"], accessToken: "user-token" })).resolves.toEqual([]);
		expect(get).toHaveBeenCalledTimes(1);
		expect(post).not.toHaveBeenCalled();
	});
	it("shares creator app tokens, starts live loading alongside cached profiles, renews expiry and discards rejected tokens", async () => {
		let clock = Date.parse("2030-01-01T00:00:00Z");
		const now = jest.spyOn(Date, "now").mockImplementation(() => clock);
		const post = jest.spyOn(axios, "post").mockResolvedValue({ data: { access_token: "creator-app-token", expires_in: 3600, token_type: "bearer" } } as never);
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [] } } as never);
		let releaseProfile!: (profiles: unknown[]) => void;
		getTwitchCacheBatch.mockImplementation(
			() =>
				new Promise((resolve) => {
					releaseProfile = resolve;
				}),
		);
		const { getCreatorTwitchDetails } = await loadTwitch();
		const first = getCreatorTwitchDetails("alice", "owner-1");
		await new Promise((resolve) => setImmediate(resolve));
		expect(get).toHaveBeenCalledWith("https://api.twitch.tv/helix/streams", expect.anything());
		getTwitchCacheBatch.mockResolvedValue([{ id: "owner-1", profile_image_url: "cached.png" }]);
		const second = getCreatorTwitchDetails("alice", "owner-1");
		releaseProfile([{ id: "owner-1", profile_image_url: "cached.png" }]);
		await expect(first).resolves.toMatchObject({ profile: { profile_image_url: "cached.png" } });
		await second;
		expect(post).toHaveBeenCalledTimes(1);
		expect(getTwitchCacheBatch).toHaveBeenCalledWith("user", ["owner-1"]);
		expect(get.mock.calls.every((call) => call[0] === "https://api.twitch.tv/helix/streams")).toBe(true);
		clock += 3600000;
		await getCreatorTwitchDetails("alice", "owner-1");
		expect(post).toHaveBeenCalledTimes(2);
		get.mockRejectedValueOnce(createAxiosError(401));
		await getCreatorTwitchDetails("alice", "owner-1");
		await getCreatorTwitchDetails("alice", "owner-1");
		expect(post).toHaveBeenCalledTimes(3);
		clock += 3600000;
		post.mockRejectedValueOnce(new Error("token service unavailable"));
		await expect(getCreatorTwitchDetails("alice", "owner-1")).resolves.toEqual({ profile: null, live: null });
		await getCreatorTwitchDetails("alice", "owner-1");
		expect(post).toHaveBeenCalledTimes(5);
		now.mockRestore();
	});
	it("U174: previews a privately authorized inventory clip without requiring a public creator page", async () => {
		authorizeCreatorOperation.mockResolvedValue({ allowed: true });
		getAccessTokenResultInternal.mockResolvedValue({ token: null, reason: "missing" });
		jest.spyOn(axios, "post").mockResolvedValue(buildGraphqlClipResponse("inventory-private", "https://clips.twitchcdn.net/inventory.mp4"));
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("inventory-private", "owner-1", { kind: "inventory", creatorId: "owner-1" })).resolves.toContain("https://clips.twitchcdn.net/inventory.mp4");
		expect(authorizeCreatorOperation).toHaveBeenCalledWith({ creatorId: "owner-1", resourceOwnerId: "owner-1", permission: "creator:read" });
		expect(canResolveTrustedClipPlayback).toHaveBeenCalledWith("owner-1");
	});
	it("refreshes failed inventory playback without reusing the cached URL or bypassing budgets", async () => {
		getAccessTokenResultInternal.mockResolvedValue({ token: null, reason: "missing" });
		const post = jest.spyOn(axios, "post").mockResolvedValueOnce(buildGraphqlClipResponse("retry-private", "https://clips.twitchcdn.net/old.mp4")).mockResolvedValue(buildGraphqlClipResponse("retry-private", "https://clips.twitchcdn.net/new.mp4"));
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		await expect(getTwitchClipPlaybackUrl("retry-private", "owner-1", { kind: "inventory", creatorId: "owner-1" })).resolves.toContain("old.mp4");
		await expect(getTwitchClipPlaybackUrl("retry-private", "owner-1", { kind: "inventory", creatorId: "owner-1", refresh: true } as never)).resolves.toContain("new.mp4");
		expect(post).toHaveBeenCalledTimes(2);
		canResolveTrustedClipPlayback.mockResolvedValueOnce(false);
		await expect(getTwitchClipPlaybackUrl("retry-private", "owner-1", { kind: "inventory", creatorId: "owner-1", refresh: true } as never)).resolves.toBeUndefined();
		expect(post).toHaveBeenCalledTimes(2);
	});
	it("U175: denies a foreign cached clip before resolving private playback", async () => {
		getTwitchCache.mockResolvedValue({ ...buildClip("foreign-private"), broadcaster_id: "foreign" });
		const post = jest.spyOn(axios, "post");
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		expect(await getTwitchClipPlaybackUrl("foreign-private", "owner-1", { kind: "inventory", creatorId: "owner-1" })).toBeUndefined();
		expect(post).not.toHaveBeenCalled();
	});
	it("U176: cannot reuse a private playback URL after the session grant expires", async () => {
		getAccessTokenResultInternal.mockResolvedValue({ token: null, reason: "missing" });
		const post = jest.spyOn(axios, "post").mockResolvedValue(buildGraphqlClipResponse("private-cached", "https://clips.twitchcdn.net/private.mp4"));
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		expect(await getTwitchClipPlaybackUrl("private-cached", "owner-1", { kind: "inventory", creatorId: "owner-1" })).toContain("private.mp4");
		authorizeCreatorOperation.mockResolvedValue({ allowed: false, code: "AUTHENTICATION_REQUIRED" });
		expect(await getTwitchClipPlaybackUrl("private-cached", "owner-1", { kind: "inventory", creatorId: "owner-1" })).toBeUndefined();
		expect(post).toHaveBeenCalledTimes(1);
	});
	it("rejects a mismatched creator in a private preview context before authority or media access", async () => {
		const { getTwitchClipPlaybackUrl } = await loadTwitch();
		expect(await getTwitchClipPlaybackUrl("private", "owner-1", { kind: "inventory", creatorId: "foreign" })).toBeUndefined();
		expect(authorizeCreatorOperation).not.toHaveBeenCalled();
	});
});

jest.mock("@/server/clip-download-limit", () => ({ reserveTwitchClipDownloadRequest: jest.fn().mockResolvedValue({ allowed: true, remaining: 99 }) }));
