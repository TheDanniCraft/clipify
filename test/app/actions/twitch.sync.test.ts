/** @jest-environment node */
export {};

import axios from "axios";
import { TwitchCacheType } from "@types";

const deleteTwitchCacheByPrefix = jest.fn();
const deleteTwitchCacheKeys = jest.fn();
const getAccessToken = jest.fn();
const getAccessTokenServer = jest.fn();
const getTwitchCache = jest.fn();
const getTwitchCacheByPrefixEntries = jest.fn();
const setTwitchCache = jest.fn();
const setTwitchCacheBatch = jest.fn();
const getAccessTokenInternal = jest.fn();
const validateAuth = jest.fn();

const connect = jest.fn();
const poolQuery = jest.fn();

jest.mock("@actions/database", () => ({
	deleteTwitchCacheByPrefix: (...args: unknown[]) => deleteTwitchCacheByPrefix(...args),
	deleteTwitchCacheKeys: (...args: unknown[]) => deleteTwitchCacheKeys(...args),
	getAccessToken: (...args: unknown[]) => getAccessToken(...args),
	getAccessTokenServer: (...args: unknown[]) => getAccessTokenServer(...args),
	getAccessTokenResultServer: jest.fn(),
	getOverlayBySecret: jest.fn(),
	getOverlayPublic: jest.fn(),
	getPlaylistRuntimeClipsForOwnerServer: jest.fn(),
	getTwitchCache: (...args: unknown[]) => getTwitchCache(...args),
	getTwitchCacheBatch: jest.fn(),
	getTwitchCacheByPrefixEntries: (...args: unknown[]) => getTwitchCacheByPrefixEntries(...args),
	getTwitchCacheEntry: jest.fn(),
	getTwitchCacheStale: jest.fn(),
	getTwitchCacheStaleBatch: jest.fn(),
	setTwitchCache: (...args: unknown[]) => setTwitchCache(...args),
	setTwitchCacheBatch: (...args: unknown[]) => setTwitchCacheBatch(...args),
}));

jest.mock("@actions/auth", () => ({
	validateAuth: (...args: unknown[]) => validateAuth(...args),
}));

jest.mock("@/server/tokens", () => ({
	getAccessTokenInternal: (...args: unknown[]) => getAccessTokenInternal(...args),
}));

jest.mock("@/db/client", () => ({
	dbPool: {
		query: (...args: unknown[]) => poolQuery(...args),
		connect: (...args: unknown[]) => connect(...args),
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
	inArray: jest.fn(),
	sql: Object.assign(
		jest.fn(() => "sql"),
		{
			join: jest.fn((parts: unknown[], separator = " ") => parts.join(String(separator))),
			raw: jest.fn((value: unknown) => String(value)),
		},
	),
}));

function buildClip(id: string) {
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
		view_count: 1,
		created_at: "2026-01-01T00:00:00.000Z",
		thumbnail_url: "https://thumb",
		duration: 30,
	};
}

function createLockClient(locked: boolean, options: { lowerBound?: string } = {}) {
	return {
		query: jest.fn().mockImplementation(async (statement: string, parameters?: string[]) => {
			if (statement.startsWith('SELECT value FROM "twitchCache"')) {
				const value = await getTwitchCache(TwitchCacheType.Clip, parameters?.[0]);
				return { rows: value && Object.keys(value).length > 0 ? [{ value: JSON.stringify(value) }] : [] };
			}
			if (statement.includes("lower_bound")) return { rows: options.lowerBound ? [{ lower_bound: options.lowerBound }] : [] };
			return { rows: [{ locked }] };
		}),
		release: jest.fn(),
	};
}

function savedQueuedState(client: { query: jest.Mock }) {
	const insert = client.query.mock.calls.find(([statement, parameters]) => String(statement).startsWith('INSERT INTO "twitchCache"') && parameters?.[0] === "clip-sync:owner-1");
	return insert ? JSON.parse(insert[1][1]) : undefined;
}

describe("actions/twitch syncOwnerClipCache", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		connect.mockReset();
		poolQuery.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
		connect.mockResolvedValue(createLockClient(true));
		getAccessToken.mockResolvedValue({ accessToken: "token" });
		getAccessTokenServer.mockResolvedValue({ accessToken: "token" });
		getAccessTokenInternal.mockResolvedValue({ accessToken: "token" });
		getTwitchCache.mockResolvedValue({});
		getTwitchCacheByPrefixEntries.mockResolvedValue([]);
		validateAuth.mockResolvedValue(null);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	test("provider timeout logging excludes authorization headers", async () => {
		const output = jest.spyOn(console, "error").mockImplementation(() => undefined);
		const error = new axios.AxiosError("timeout", "ETIMEDOUT", { headers: { Authorization: "Bearer private-clip-token" } } as never);
		const { logTwitchError } = await import("@/app/actions/twitch");
		await logTwitchError("Clip crawl", error);
		expect(output).toHaveBeenCalled();
		expect(JSON.stringify(output.mock.calls)).not.toContain("private-clip-token");
	});
	test.each([0, 51, Number.NaN, Number.POSITIVE_INFINITY])("rejects an unbounded queued request budget %s before acquiring a connection", async (budget) => {
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		await expect(syncOwnerClipCache("owner-1", { kind: "recent", requestBudget: budget })).rejects.toThrow("INVALID_CRAWL_OPTIONS");
		expect(connect).not.toHaveBeenCalled();
	});
	it("returns busy when another worker holds the creator's crawl lock", async () => {
		const lockClient = createLockClient(false);
		connect.mockResolvedValue(lockClient);
		const axiosSpy = jest.spyOn(axios, "get");

		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "recent", requestBudget: 5 })).toEqual({ status: "busy" });

		expect(getAccessTokenInternal).not.toHaveBeenCalled();
		expect(axiosSpy).not.toHaveBeenCalled();
		expect(lockClient.release).toHaveBeenCalled();
	});

	it("reports an unavailable creator token without calling Twitch", async () => {
		getAccessTokenInternal.mockResolvedValue(null);
		const axiosSpy = jest.spyOn(axios, "get");

		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "recent", requestBudget: 5 })).toEqual({ status: "unavailable" });

		expect(axiosSpy).not.toHaveBeenCalled();
	});

	it("uses the creator's Twitch signup as the lower bound and finishes history there", async () => {
		const client = createLockClient(true, { lowerBound: "2022-01-01T00:00:00.000Z" });
		connect.mockResolvedValue(client);
		getTwitchCache.mockResolvedValue({ firstFetchAt: "2026-01-01T00:00:00.000Z", backfillWindowEnd: "2021-01-01T00:00:00.000Z", backfillComplete: false });
		const getSpy = jest.spyOn(axios, "get");

		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 5 })).toMatchObject({ status: "completed", backfillComplete: true });

		expect(getSpy).not.toHaveBeenCalled();
		expect(savedQueuedState(client)).toMatchObject({ backfillComplete: true, backfillWindowEnd: "2021-01-01T00:00:00.000Z" });
	});

	it("defers every crawl while the creator is rate-limited", async () => {
		const until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
		getTwitchCache.mockResolvedValue({ rateLimitedUntil: until, backfillComplete: false });
		const getSpy = jest.spyOn(axios, "get");

		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "recent", requestBudget: 5 })).toEqual({ status: "retry", retryAt: until });

		expect(getSpy).not.toHaveBeenCalled();
	});

	it("clears an expired rate limit before crawling", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		getTwitchCache.mockResolvedValue({ rateLimitedUntil: "2000-01-01T00:00:00.000Z", backfillComplete: true });
		const getSpy = jest.spyOn(axios, "get");

		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 5 })).toMatchObject({ status: "completed", backfillComplete: true });

		expect(getSpy).not.toHaveBeenCalled();
		expect(savedQueuedState(client)).not.toHaveProperty("rateLimitedUntil");
	});

	it("blocks force refresh during cooldown", async () => {
		validateAuth.mockResolvedValue({ id: "owner-1" } as never);
		getTwitchCache.mockImplementation((cacheType: TwitchCacheType, key: string) => {
			if (cacheType === TwitchCacheType.Clip && key === "clip-sync-force:owner-1") {
				return Promise.resolve({ lastForcedAt: new Date().toISOString() });
			}
			return Promise.resolve({});
		});

		const { forceRefreshOwnClipCache } = await import("@/app/actions/twitch");
		const result = await forceRefreshOwnClipCache();

		expect(result).toEqual(
			expect.objectContaining({
				ok: false,
				reason: "cooldown",
			}),
		);
		expect(deleteTwitchCacheByPrefix).not.toHaveBeenCalled();
		expect(deleteTwitchCacheKeys).not.toHaveBeenCalled();
	});

	it("queues a refresh without resetting history while the crawler is busy", async () => {
		validateAuth.mockResolvedValue({ id: "owner-1" } as never);
		getTwitchCache.mockResolvedValue({});
		connect.mockResolvedValue(createLockClient(false));
		const { forceRefreshOwnClipCache } = await import("@/app/actions/twitch");
		expect(await forceRefreshOwnClipCache()).toMatchObject({ ok: true, accepted: true });
		expect(deleteTwitchCacheKeys).not.toHaveBeenCalled();
		expect(deleteTwitchCacheByPrefix).not.toHaveBeenCalled();
		expect(setTwitchCache).not.toHaveBeenCalled();
	});

	it("forces clip cache refresh and records cooldown timestamp", async () => {
		validateAuth.mockResolvedValue({ id: "owner-1" } as never);
		getTwitchCache.mockImplementation((cacheType: TwitchCacheType, key: string) => {
			if (cacheType === TwitchCacheType.Clip && key === "clip-sync-force:owner-1") {
				return Promise.resolve({});
			}
			if (cacheType === TwitchCacheType.Clip && key === "clip-sync:owner-1") {
				return Promise.resolve({});
			}
			return Promise.resolve({});
		});
		const refreshLock = createLockClient(true);
		connect.mockResolvedValueOnce(refreshLock).mockResolvedValueOnce(createLockClient(false));

		const { forceRefreshOwnClipCache } = await import("@/app/actions/twitch");
		const result = await forceRefreshOwnClipCache();
		await new Promise<void>((resolve) => setImmediate(resolve));

		expect(result).toEqual(
			expect.objectContaining({
				ok: true,
				cooldownMs: expect.any(Number),
			}),
		);
		expect(deleteTwitchCacheByPrefix).not.toHaveBeenCalled();
		expect(deleteTwitchCacheKeys).not.toHaveBeenCalled();
		expect(refreshLock.query).not.toHaveBeenCalledWith(expect.stringContaining('DELETE FROM "twitchCache"'), expect.anything());
		expect(refreshLock.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO clip_crawl_jobs"), ["owner-1"]);
		expect(refreshLock.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "twitchCache"'), ["clip-sync-force:owner-1", expect.stringContaining("lastForcedAt")]);
		expect(refreshLock.query).toHaveBeenCalledWith("COMMIT");
	});

	it("rejects acceptance and rolls back if cooldown persistence fails", async () => {
		validateAuth.mockResolvedValue({ id: "owner-1" } as never);
		getTwitchCache.mockResolvedValue({});
		const client = createLockClient(true);
		const query = client.query.getMockImplementation()!;
		client.query.mockImplementation(async (sql: string, ...args: unknown[]) => {
			if (sql.startsWith('INSERT INTO "twitchCache"')) throw new Error("cache write failed");
			return query(sql, ...args);
		});
		connect.mockResolvedValue(client);
		const { forceRefreshOwnClipCache } = await import("@/app/actions/twitch");
		await expect(forceRefreshOwnClipCache()).rejects.toThrow("cache write failed");
		expect(client.query).toHaveBeenCalledWith("ROLLBACK");
		expect(client.query).not.toHaveBeenCalledWith("COMMIT");
		expect(connect).toHaveBeenCalledTimes(1);
	});

	it("returns success on force refresh even when background sync fails", async () => {
		const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
		validateAuth.mockResolvedValue({ id: "owner-1" } as never);
		getTwitchCache.mockResolvedValue({});
		connect.mockResolvedValueOnce(createLockClient(true));
		poolQuery.mockRejectedValueOnce(new Error("db unavailable"));

		const { forceRefreshOwnClipCache } = await import("@/app/actions/twitch");
		const result = await forceRefreshOwnClipCache();
		await new Promise<void>((resolve) => setImmediate(resolve));

		expect(result).toEqual(
			expect.objectContaining({
				ok: true,
				cooldownMs: expect.any(Number),
			}),
		);
		expect(consoleSpy).toHaveBeenCalled();
	});

	it("queued history for a new creator fetches top and featured clips, then walks wide windows", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [buildClip("clip-1")], pagination: {} } } as never);
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		const result = await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 3 });
		expect(result).toMatchObject({ status: "completed", backfillComplete: false });
		const params = get.mock.calls.map(([, config]) => (config as { params: Record<string, unknown> }).params);
		expect(params[0]).toMatchObject({ broadcaster_id: "owner-1", first: 100, started_at: undefined, ended_at: undefined, is_featured: undefined });
		expect(params[1]).toMatchObject({ started_at: undefined, ended_at: undefined, is_featured: true });
		expect(Date.parse(String(params[2].ended_at)) - Date.parse(String(params[2].started_at))).toBe(365 * 24 * 60 * 60 * 1000);
		expect(poolQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "twitchCache"'), expect.any(Array));
		expect(savedQueuedState(client)).toMatchObject({ firstFetchAt: expect.any(String), backfillWindowEnd: expect.any(String) });
	});

	it("a requested refresh scans finished history again from the newest clips", async () => {
		const client = createLockClient(true, { lowerBound: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString() });
		connect.mockResolvedValue(client);
		getTwitchCache.mockResolvedValue({ firstFetchAt: "2026-01-01T00:00:00.000Z", backfillComplete: true, backfillWindowEnd: "2020-01-01T00:00:00.000Z", lastIncrementalSyncAt: "2026-01-02T00:00:00.000Z" });
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [buildClip("missed")], pagination: {} } } as never);
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		expect(await syncOwnerClipCache("owner-1", { kind: "backfill", force: true, requestMarker: "refresh-1", requestBudget: 5 })).toMatchObject({ status: "completed", backfillComplete: true });
		expect(get).toHaveBeenCalledTimes(1);
		expect(poolQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "twitchCache"'), [expect.stringContaining("clip:owner-1:missed")]);
		expect(savedQueuedState(client)).toMatchObject({ backfillComplete: true, backfillRequestMarker: "refresh-1", lastIncrementalSyncAt: "2026-01-02T00:00:00.000Z" });
	});

	it.each([
		["the same request retried", { backfillComplete: true, backfillRequestMarker: "refresh-1" }],
		["a scheduled run", { backfillComplete: true }],
	])("finished history is not scanned again by %s", async (label, state) => {
		getTwitchCache.mockResolvedValue(state);
		const get = jest.spyOn(axios, "get");
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		const requested = label !== "a scheduled run";
		expect(await syncOwnerClipCache("owner-1", { kind: "backfill", force: requested, requestMarker: requested ? "refresh-1" : undefined, requestBudget: 5 })).toMatchObject({ backfillComplete: true });
		expect(get).not.toHaveBeenCalled();
	});

	it("a requested refresh continues unfinished history instead of starting over", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		getTwitchCache.mockResolvedValue({ firstFetchAt: "2026-01-01T00:00:00.000Z", backfillWindowEnd: "2020-01-01T00:00:00.000Z", backfillCursor: "history-cursor", backfillWindowPages: 2 });
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [], pagination: {} } } as never);
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		await syncOwnerClipCache("owner-1", { kind: "backfill", force: true, requestMarker: "refresh-1", requestBudget: 1 });
		expect((get.mock.calls[0][1] as { params: Record<string, unknown> }).params).toMatchObject({ after: "history-cursor", ended_at: "2020-01-01T00:00:00.000Z" });
	});

	it("a rate-limited queued history slice retries at Twitch's reset time without losing progress", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		const reset = Math.floor(Date.now() / 1000) + 120;
		jest
			.spyOn(axios, "get")
			.mockResolvedValueOnce({ data: { data: [buildClip("clip-1")], pagination: {} } } as never)
			.mockRejectedValueOnce(new axios.AxiosError("limited", "ERR_BAD_REQUEST", undefined, undefined, { status: 429, headers: { "ratelimit-reset": String(reset) } } as never));
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		const result = await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 5 });
		expect(result).toMatchObject({ status: "retry", retryAt: new Date(reset * 1000).toISOString() });
		expect(savedQueuedState(client)).toMatchObject({ rateLimitedUntil: new Date(reset * 1000).toISOString() });
		expect(savedQueuedState(client).firstFetchAt).toBeUndefined();
	});

	it("a queued slice stops early when the Twitch bucket runs low and resumes after the reset", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		const reset = Math.floor(Date.now() / 1000) + 45;
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [buildClip("clip-1")], pagination: {} }, headers: { "ratelimit-limit": "800", "ratelimit-remaining": "40", "ratelimit-reset": String(reset) } } as never);
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		const result = await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 5 });
		expect(get).toHaveBeenCalledTimes(1);
		expect(result).toMatchObject({ status: "completed", backfillComplete: false, retryAt: new Date(reset * 1000).toISOString() });
		expect(savedQueuedState(client)?.rateLimitedUntil).toBeUndefined();
	});

	it("a queued slice with a healthy Twitch bucket uses its whole request budget", async () => {
		const client = createLockClient(true);
		connect.mockResolvedValue(client);
		const get = jest.spyOn(axios, "get").mockResolvedValue({ data: { data: [buildClip("clip-1")], pagination: {} }, headers: { "ratelimit-limit": "800", "ratelimit-remaining": "700" } } as never);
		const { syncOwnerClipCache } = await import("@/app/actions/twitch");
		const result = await syncOwnerClipCache("owner-1", { kind: "backfill", requestBudget: 3 });
		expect(get).toHaveBeenCalledTimes(3);
		expect(result).toMatchObject({ status: "completed", retryAt: undefined });
	});
});

jest.mock("@/server/clip-download-limit", () => ({ reserveTwitchClipDownloadRequest: jest.fn().mockResolvedValue({ allowed: true, remaining: 99 }) }));
