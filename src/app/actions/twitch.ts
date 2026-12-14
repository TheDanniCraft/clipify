/* istanbul ignore file */
"use server";
import { rememberClipBroadcast, type ClipBroadcastReference } from "@lib/clipBroadcast";
import { resolveLightTwitchClipPlaybackUrl, resolveTwitchClipPlaybackUrl } from "@/server/clip-playback-resolver";

import axios, { type AxiosResponse } from "axios";
import { crawlRecentClips, type RecentCrawlState } from "@/server/clip-crawler/recent";
import { crawlHistory, restartFinishedHistory, DEFAULT_HISTORY_MAX_WINDOW_MS, type HistoryCrawlState } from "@/server/clip-crawler/history";
import type { ClipCrawlOptions, ClipCrawlResult } from "@/server/clip-crawler/types";
import { AuthenticatedUser, Game, Overlay, OverlayType, PlaybackMode, RewardStatus, TwitchApiResponse, TwitchAppAccessTokenResponse, TwitchCacheType, TwitchClip, TwitchClipResponse, TwitchReward, TwitchRewardResponse, TwitchUserResponse } from "@types";
import { getAccessToken, getAccessTokenServer, getClipQueueByOverlayId, getModQueueByBroadcasterId, getOverlayBySecret, getOverlayPublic, getPlaylistRuntimeClipsForOwnerServer, getTwitchCache, getTwitchCacheBatch, getTwitchCacheEntry, getTwitchCacheStale, getTwitchCacheStaleBatch, setTwitchCache, setTwitchCacheBatch } from "@actions/database";
import { getAccessTokenInternal } from "@/server/tokens";
import { isPreview } from "@actions/utils";
import { resolveEventSubCallbackUrl, resolveEventSubPreviousCallbackUrls } from "@lib/baseUrl";
import { isTitleBlocked } from "@/app/utils/regexFilter";
import { dbPool } from "@/db/client";
import { REWARD_NOT_FOUND } from "@lib/twitchErrors";
import { validateAuth } from "@actions/auth";
import { canResolveDemoClipPlayback, canResolvePublicClipPlayback, canResolveTrustedClipPlayback, tryRateLimit } from "@actions/rateLimit";
import { TWITCH_CLIPS_LAUNCH_MS } from "@lib/constants";
import { operationalCount, operationalDuration } from "@lib/operationalHealth";
import { authorizeCreatorOperation } from "@/auth/authorize-operation";
import { canPreviewInventoryClip } from "@/server/creator-library";
import { readCachedClipsByOwner } from "@/server/clip-cache-read";
import { signalCrawlDemand } from "@/server/clip-crawler/queue";
import { createClipSliceGuard } from "@/server/clip-crawler/slice-guard";
import { liveStatusFor, readLiveState } from "@/server/clip-crawler/live-signals";

export async function logTwitchError(context: string, error: unknown) {
	if (axios.isAxiosError(error)) {
		if (error.response) console.error("%s:", context, error.response.data);
		else console.error("%s:", context, { message: error.message, code: error.code });
	} else {
		console.error("%s:", context, error);
	}
}

type EventSubSubscription = {
	id: string;
	type: string;
	status: string;
	condition?: Record<string, string>;
	transport?: {
		method?: string;
		callback?: string;
	};
};

type ClipSyncState = RecentCrawlState &
	HistoryCrawlState & {
		lastIncrementalSyncAt?: string;
		lastBackfillSyncAt?: string;
		backfillCursor?: string;
		backfillWindowEnd?: string;
		backfillWindowSizeMs?: number;
		backfillComplete?: boolean;
		backfillWindowPages?: number;
		rateLimitedUntil?: string;
	};

type CachedClipValue = {
	clip: TwitchClip;
	broadcast?: ClipBroadcastReference;
	unavailable?: boolean;
	lastSeenAt?: string;
	lastValidatedAt?: string;
};

function parsePositiveInt(value: string | undefined, fallback: number) {
	const parsed = Number(value);
	if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
	return Math.floor(parsed);
}
/** Widest queued history window; lower it to trade more requests for less listing loss per pass. */
const CLIP_HISTORY_MAX_WINDOW_MS = Math.min(DEFAULT_HISTORY_MAX_WINDOW_MS, parsePositiveInt(process.env.CLIP_BACKFILL_MAX_WINDOW_DAYS, 365) * 24 * 60 * 60 * 1000);
const CLIP_VALIDATION_STALE_MS = Math.max(5 * 60 * 1000, parsePositiveInt(process.env.CLIP_VALIDATION_STALE_MS, 6 * 60 * 60 * 1000));
const CLIP_CACHE_PREFIX = (ownerId: string) => `clip:${ownerId}:`;
const CLIP_SYNC_STATE_KEY = (ownerId: string) => `clip-sync:${ownerId}`;

function toClipCacheKey(ownerId: string, clipId: string) {
	return `${CLIP_CACHE_PREFIX(ownerId)}${clipId}`;
}

function parseCachedClipValue(value: CachedClipValue | TwitchClip | null | undefined): TwitchClip | null {
	/* istanbul ignore next */
	if (!value || typeof value !== "object") return null;
	if ("clip" in value && value.clip) return value.clip;
	if ("id" in value && typeof value.id === "string") return value as TwitchClip;
	return null;
}

function normalizeGameSearchText(value: string): string {
	return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function buildGameSearchQueries(query: string): string[] {
	const base = query.trim();
	const normalized = normalizeGameSearchText(base);
	const spaced = base.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
	const compact = base
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	const fallbackPrefix = normalized.length > 5 ? normalized.slice(0, 6) : "";

	return Array.from(new Set([base, spaced, compact, normalized, fallbackPrefix].filter((entry) => entry.length >= 2)));
}

function levenshteinDistance(a: string, b: string): number {
	const dp: number[] = new Array(b.length + 1);
	for (let j = 0; j <= b.length; j++) dp[j] = j;
	for (let i = 1; i <= a.length; i++) {
		let prev = dp[0];
		dp[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const temp = dp[j];
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
			prev = temp;
		}
	}
	return dp[b.length];
}

function scoreGameSearchResult(game: Game, rawQuery: string): number {
	const query = normalizeGameSearchText(rawQuery);
	const name = normalizeGameSearchText(game.name);
	if (!query) return 999;
	if (name === query) return 0;
	if (name.startsWith(query)) return 1;
	if (name.includes(query)) return 2;
	if (query.startsWith(name)) return 3;
	const boundedName = name.slice(0, Math.max(query.length + 2, 8));
	return 10 + levenshteinDistance(boundedName, query);
}

function getRateLimitResumeAt(error: unknown, nowMs: number): string | null {
	if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
	const retryAfterRaw = error.response?.headers?.["retry-after"];
	const resetRaw = error.response?.headers?.["ratelimit-reset"];

	/* istanbul ignore next */
	const retryAfterSeconds = Number.parseInt(Array.isArray(retryAfterRaw) ? retryAfterRaw[0] : (retryAfterRaw ?? "").toString(), 10);
	/* istanbul ignore next */
	if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
		return new Date(nowMs + retryAfterSeconds * 1000).toISOString();
	}

	/* istanbul ignore next */
	const resetSeconds = Number.parseInt(Array.isArray(resetRaw) ? resetRaw[0] : (resetRaw ?? "").toString(), 10);
	/* istanbul ignore next */
	if (Number.isFinite(resetSeconds) && resetSeconds > 0) {
		/* istanbul ignore next */
		return new Date(resetSeconds * 1000).toISOString();
	}

	// Fallback: back off one minute when Twitch does not provide explicit headers.
	/* istanbul ignore next */
	return new Date(nowMs + 60_000).toISOString();
}

const CLIP_PLAYBACK_URL_TTL_MS = 60_000;
const MAX_CLIP_PLAYBACK_URLS = 1_000;
const clipPlaybackUrlCache = new Map<string, { url: string; expiresAt: number }>();
const clipPlaybackUrlRequests = new Map<string, Promise<string | undefined>>();

export type ClipPlaybackContext = { kind: "inventory"; creatorId: string; refresh?: boolean; light?: boolean } | { kind: "overlay"; overlayId: string; secret?: string } | { kind: "demo"; overlayId: string } | { kind: "gallery"; galleryId: string; preview?: boolean } | { kind: "creator"; username: string; light?: boolean };

async function canPlayClipInContext(clipId: string, broadcasterId: string, context: ClipPlaybackContext | undefined) {
	if (!clipId || !broadcasterId || !context || typeof context !== "object") return false;
	if (context.kind === "inventory") return canPreviewInventoryClip({ creatorId: broadcasterId, contextCreatorId: context.creatorId, clipId }, () => getCachedClipByOwner(broadcasterId, clipId));
	if (context.kind === "demo") {
		if (!process.env.DEMO_OVERLAY_ID || context.overlayId !== process.env.DEMO_OVERLAY_ID) return false;
		const overlay = await getOverlayPublic(context.overlayId).catch(() => null);
		if (!overlay || overlay.status === "paused" || ("ownerDisabled" in overlay && overlay.ownerDisabled)) return false;
		const clip = await getDemoClip(clipId);
		return clip?.id === clipId && clip.broadcaster_id === broadcasterId;
	}
	if (context.kind === "overlay") {
		if (typeof context.overlayId !== "string") return false;
		const overlay = context.secret ? await getOverlayBySecret(context.overlayId, context.secret).catch(() => null) : await getOverlayPublic(context.overlayId).catch(() => null);
		if (!overlay || overlay.ownerId !== broadcasterId || overlay.status === "paused" || ("ownerDisabled" in overlay && overlay.ownerDisabled)) return false;
		if ((await getTwitchClipsForOverlay(overlay, undefined, false, true)).some((entry) => entry.id === clipId && entry.broadcaster_id === broadcasterId)) return true;
		if (!context.secret) return false;
		const [viewerQueue, modQueue] = await Promise.all([getClipQueueByOverlayId(overlay.id), getModQueueByBroadcasterId(broadcasterId)]);
		return viewerQueue.some((entry) => entry.clipId === clipId) || modQueue.some((entry) => entry.clipId === clipId);
	}
	if (context.kind === "gallery") {
		if (typeof context.galleryId !== "string") return false;
		const { getGalleryPreview, getPublicGallery } = await import("@actions/gallery");
		const bundle = context.preview === true ? await getGalleryPreview(context.galleryId) : await getPublicGallery(context.galleryId);
		if (!bundle || bundle.gallery.ownerId !== broadcasterId) return false;
		const clip = bundle.clips.find((entry) => entry.id === clipId) ?? (context.preview === true ? await getCachedClipByOwner(broadcasterId, clipId) : null);
		return clip?.id === clipId && clip.broadcaster_id === broadcasterId;
	}
	if (context.kind === "creator") {
		if (typeof context.username !== "string") return false;
		const { canPlayPublicCreatorClip } = await import("@actions/creatorPage");
		return canPlayPublicCreatorClip(context.username, clipId, broadcasterId);
	}
	return false;
}

function cacheClipPlaybackUrl(key: string, url: string) {
	const now = Date.now();
	for (const [cachedKey, entry] of clipPlaybackUrlCache) {
		if (entry.expiresAt <= now) clipPlaybackUrlCache.delete(cachedKey);
	}
	while (clipPlaybackUrlCache.size >= MAX_CLIP_PLAYBACK_URLS) {
		const oldestKey = clipPlaybackUrlCache.keys().next().value as string | undefined;
		if (!oldestKey) break;
		clipPlaybackUrlCache.delete(oldestKey);
	}
	clipPlaybackUrlCache.set(key, { url, expiresAt: now + CLIP_PLAYBACK_URL_TTL_MS });
}

export async function getTwitchClipPlaybackUrl(clipId: string, broadcasterId: string, context: ClipPlaybackContext): Promise<string | undefined> {
	const started = Date.now();
	if (!(await canPlayClipInContext(clipId, broadcasterId, context))) {
		operationalCount("clipify.clip_fetch.requests", 1, { outcome: "not_authorized" });
		return undefined;
	}
	const isLight = (context.kind === "inventory" || context.kind === "creator") && context.light === true;
	const key = `${broadcasterId}:${clipId}${isLight ? ":light" : ""}`;
	if (context.kind === "inventory" && context.refresh === true) clipPlaybackUrlCache.delete(key);
	const cached = clipPlaybackUrlCache.get(key);
	if (cached && cached.expiresAt > Date.now()) {
		operationalCount("clipify.clip_fetch.requests", 1, { outcome: "cache_hit" });
		return cached.url;
	}
	if (cached) clipPlaybackUrlCache.delete(key);

	const pending = clipPlaybackUrlRequests.get(key);
	if (pending) {
		operationalCount("clipify.clip_fetch.requests", 1, { outcome: "coalesced" });
		return pending;
	}
	const allowed = context.kind === "demo" ? await canResolveDemoClipPlayback(broadcasterId) : context.kind === "inventory" || (context.kind === "overlay" && context.secret) ? await canResolveTrustedClipPlayback(broadcasterId) : await canResolvePublicClipPlayback(broadcasterId);
	if (!allowed) {
		operationalCount("clipify.clip_fetch.requests", 1, { outcome: "not_authorized" });
		return undefined;
	}
	const authorizedCached = clipPlaybackUrlCache.get(key);
	if (authorizedCached && authorizedCached.expiresAt > Date.now()) return authorizedCached.url;
	const authorizedPending = clipPlaybackUrlRequests.get(key);
	if (authorizedPending) return authorizedPending;
	const request = isLight ? resolveLightTwitchClipPlaybackUrl(clipId, broadcasterId) : resolveTwitchClipPlaybackUrl(clipId, broadcasterId);
	clipPlaybackUrlRequests.set(key, request);
	try {
		const url = await request;
		if (url) cacheClipPlaybackUrl(key, url);
		const outcome = url ? "success" : "unavailable";
		operationalCount("clipify.clip_fetch.requests", 1, { outcome });
		operationalDuration("clipify.clip_fetch.duration", Date.now() - started, { outcome });
		return url;
	} catch (error) {
		operationalCount("clipify.clip_fetch.requests", 1, { outcome: "failed" });
		operationalDuration("clipify.clip_fetch.duration", Date.now() - started, { outcome: "failed" });
		throw error;
	} finally {
		clipPlaybackUrlRequests.delete(key);
	}
}

async function getClipSyncState(ownerId: string): Promise<ClipSyncState> {
	const state = await getTwitchCache<ClipSyncState>(TwitchCacheType.Clip, CLIP_SYNC_STATE_KEY(ownerId));
	/* istanbul ignore next */
	return state ?? {};
}

/* istanbul ignore next */
export async function getCachedClipsByOwner(ownerId: string, limit?: number): Promise<TwitchClip[]> {
	const overlayAccess = await authorizeCreatorOperation({ creatorId: ownerId, resourceOwnerId: ownerId, permission: "overlay:read" });
	if (!overlayAccess.allowed) {
		const playlistAccess = await authorizeCreatorOperation({ creatorId: ownerId, resourceOwnerId: ownerId, permission: "playlist:read" });
		if (!playlistAccess.allowed) return [];
	}
	// Opening an editor is demand too: refresh the creator's clips soon instead of on the dormant schedule.
	void signalCrawlDemand(ownerId);
	return readCachedClipsByOwner(ownerId, limit);
}

export async function getCachedClipByOwner(ownerId: string, clipId: string): Promise<TwitchClip | null> {
	if (!ownerId || !clipId) return null;
	const value = await getTwitchCache<CachedClipValue | TwitchClip>(TwitchCacheType.Clip, toClipCacheKey(ownerId, clipId));
	if (!value) return null;
	if ((value as CachedClipValue).unavailable) {
		const lastValidatedAt = (value as CachedClipValue).lastValidatedAt;
		const parsed = lastValidatedAt ? Date.parse(lastValidatedAt) : Number.NaN;
		if (Number.isFinite(parsed) && Date.now() - parsed < CLIP_VALIDATION_STALE_MS) return null;
	}
	return parseCachedClipValue(value);
}

async function internalSearchTwitchGames(query: string, authUserId: string): Promise<Game[]> {
	const token = await getAccessToken(authUserId);
	/* istanbul ignore next */
	if (!token) return [];

	try {
		const searchQueries = buildGameSearchQueries(query);
		const searchResponses = await Promise.all(
			searchQueries.map((searchQuery) =>
				axios.get<TwitchApiResponse<Game>>("https://api.twitch.tv/helix/search/categories", {
					headers: {
						Authorization: `Bearer ${token.accessToken}`,
						/* istanbul ignore next */
						"Client-Id": process.env.TWITCH_CLIENT_ID || "",
					},
					params: { query: searchQuery, first: 100 },
				}),
			),
		);
		const exactResponse = await axios.get<TwitchApiResponse<Game>>("https://api.twitch.tv/helix/games", {
			headers: {
				Authorization: `Bearer ${token.accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: { name: query },
		});

		const searchGames = searchResponses.flatMap((response) => response.data.data);
		const exactGames = exactResponse.data.data;

		// Merge and deduplicate
		const map = new Map<string, Game>();
		for (const game of exactGames) map.set(game.id, game);
		for (const game of searchGames) map.set(game.id, game);
		const games = Array.from(map.values())
			.sort((a, b) => {
				const scoreDiff = scoreGameSearchResult(a, query) - scoreGameSearchResult(b, query);
				if (scoreDiff !== 0) return scoreDiff;
				return a.name.localeCompare(b.name);
			})
			.slice(0, 100);

		const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
		/* istanbul ignore next */
		if (games.length > 0) {
			await setTwitchCacheBatch(
				TwitchCacheType.Game,
				games.map((game) => ({ key: game.id, value: game })),
				CACHE_TTL_SECONDS,
			);
		}

		// Cache the query result list as well
		await setTwitchCache(TwitchCacheType.GameQuery, query.trim().toLowerCase(), games, CACHE_TTL_SECONDS);

		return games;
	} catch (error) {
		/* istanbul ignore next */
		logTwitchError("Error searching Twitch games", error);
		/* istanbul ignore next */
		return [];
	}
}

export async function getTwitchGames(query: string, authUserId: string): Promise<Game[]> {
	const normalizedQuery = query.trim().toLowerCase();
	/* istanbul ignore next */
	if (!normalizedQuery) return [];

	const entry = await getTwitchCacheEntry<Game[]>(TwitchCacheType.GameQuery, normalizedQuery);

	const FRESH_THRESHOLD_MS = 1000 * 60 * 1; // 1 minute
	const STALE_THRESHOLD_MS = 1000 * 60 * 60 * 24; // 24 hours

	/* istanbul ignore next */
	if (entry.hit && entry.value && entry.fetchedAt) {
		/* istanbul ignore next */
		const ageMs = Date.now() - entry.fetchedAt.getTime();

		/* istanbul ignore next */
		if (ageMs < FRESH_THRESHOLD_MS) {
			// Very fresh - return immediately
			/* istanbul ignore next */
			return entry.value;
		}

		/* istanbul ignore next */
		if (ageMs < STALE_THRESHOLD_MS) {
			// Stale but usable - return immediately and refresh in background for next time
			/* istanbul ignore next */
			internalSearchTwitchGames(query, authUserId).catch((err) => {
				/* istanbul ignore next */
				console.error("Background Twitch game search refresh failed:", err);
			});
			/* istanbul ignore next */
			return entry.value;
		}
		// Too old - fall through to foreground fetch
	}

	return internalSearchTwitchGames(query, authUserId);
}

async function upsertClipsByOwner(ownerId: string, clips: TwitchClip[], durable = false) {
	if (clips.length === 0) return;
	const nowIso = new Date().toISOString();
	if (durable) {
		const rows = clips.map((clip) => ({ key: toClipCacheKey(ownerId, clip.id), value: JSON.stringify({ clip, broadcast: rememberClipBroadcast(clip), lastSeenAt: nowIso, lastValidatedAt: nowIso }) }));
		await dbPool.query(
			`INSERT INTO "twitchCache"(type,key,value,fetched_at,expires_at)
   SELECT 'clip',key,value,now(),NULL FROM jsonb_to_recordset($1::jsonb) AS items(key text,value text)
   ON CONFLICT(type,key) DO UPDATE SET
 value=(SELECT (incoming || jsonb_build_object('broadcast',COALESCE(incoming->'broadcast',
 CASE WHEN prior->>'id'=incoming#>>'{clip,id}' AND prior->>'broadcaster_id'=incoming#>>'{clip,broadcaster_id}' THEN
 COALESCE(NULLIF(stored->'broadcast','null'::jsonb),CASE WHEN nullif(prior->>'video_id','') IS NOT NULL THEN jsonb_build_object('id',prior->>'video_id','offset',prior->'vod_offset') END) END)))::text
 FROM (SELECT excluded.value::jsonb AS incoming,"twitchCache".value::jsonb AS stored,coalesce("twitchCache".value::jsonb->'clip',"twitchCache".value::jsonb) AS prior) AS history),
 fetched_at=excluded.fetched_at,expires_at=NULL`,
			[JSON.stringify(rows)],
		);
		return;
	}
	const previous =
		(await getTwitchCacheBatch<CachedClipValue | TwitchClip>(
			TwitchCacheType.Clip,
			clips.map((clip) => toClipCacheKey(ownerId, clip.id)),
		)) ?? [];
	const prior = new Map(
		previous.flatMap((value) => {
			const clip = parseCachedClipValue(value);
			return clip ? [[clip.id, value] as const] : [];
		}),
	);
	await setTwitchCacheBatch(
		TwitchCacheType.Clip,
		clips.map((clip) => ({
			key: toClipCacheKey(ownerId, clip.id),
			value: { clip, broadcast: rememberClipBroadcast(clip, prior.get(clip.id)), lastSeenAt: nowIso, lastValidatedAt: nowIso } satisfies CachedClipValue,
		})),
	);
}

export async function resolvePlayableClip(overlayId: string, clip: TwitchClip, overlaySecret?: string, demo = false): Promise<TwitchClip | null> {
	if (!overlayId || !clip || typeof clip.id !== "string" || !clip.id) return null;
	if (demo) {
		if (!process.env.DEMO_OVERLAY_ID || overlayId !== process.env.DEMO_OVERLAY_ID) return null;
		const demoOverlay = await getOverlayPublic(overlayId);
		if (!demoOverlay || demoOverlay.status === "paused" || ("ownerDisabled" in demoOverlay && demoOverlay.ownerDisabled)) return null;
		const demoClip = await getDemoClip(clip.id);
		return demoClip?.id === clip.id && demoClip.broadcaster_id === clip.broadcaster_id ? demoClip : null;
	}
	const overlay = overlaySecret ? await getOverlayBySecret(overlayId, overlaySecret) : await getOverlayPublic(overlayId);
	if (!overlay || overlay.status === "paused" || ("ownerDisabled" in overlay && overlay.ownerDisabled)) return null;
	const ownerId = overlay.ownerId;
	if (!(await canPlayClipInContext(clip.id, ownerId, { kind: "overlay", overlayId, secret: overlaySecret }))) return null;
	const key = toClipCacheKey(ownerId, clip.id);
	const cached = await getTwitchCache<CachedClipValue | TwitchClip>(TwitchCacheType.Clip, key);
	const nowIso = new Date().toISOString();
	/* istanbul ignore next */
	const cachedValue = cached && typeof cached === "object" ? (cached as CachedClipValue | TwitchClip) : null;
	const cachedClip = parseCachedClipValue(cachedValue);
	const isStaleValidation = (lastValidatedAt?: string): boolean => {
		/* istanbul ignore next */
		if (!lastValidatedAt) return true;
		const timestamp = Date.parse(lastValidatedAt);
		/* istanbul ignore next */
		if (!Number.isFinite(timestamp)) return true;
		return Date.now() - timestamp >= CLIP_VALIDATION_STALE_MS;
	};

	if (cachedValue && "unavailable" in cachedValue && (cachedValue as CachedClipValue).unavailable) {
		const lastValidatedAt = (cachedValue as CachedClipValue).lastValidatedAt;
		const stale = isStaleValidation(lastValidatedAt);
		/* istanbul ignore next */
		if (!stale) return null;
	}

	/* istanbul ignore next */
	const lastValidatedAt = cachedValue && "lastValidatedAt" in (cachedValue as CachedClipValue) ? (cachedValue as CachedClipValue).lastValidatedAt : undefined;
	const stale = isStaleValidation(lastValidatedAt);
	if (!stale) {
		return cachedClip ?? clip;
	}

	const lookup = await getTwitchClipLookup(clip.id, ownerId);
	const fresh = lookup.clip;
	if (!fresh) {
		if (lookup.status === "not_found" && cachedClip?.broadcaster_id === ownerId)
			await setTwitchCache(TwitchCacheType.Clip, key, {
				/* istanbul ignore next */
				clip: cachedClip,
				broadcast: rememberClipBroadcast(cachedClip, cachedValue),
				unavailable: true,
				lastSeenAt: (cachedValue as CachedClipValue | null)?.lastSeenAt ?? nowIso,
				lastValidatedAt: nowIso,
			} satisfies CachedClipValue);
		return null;
	}

	if (fresh.broadcaster_id !== ownerId) return fresh;
	await setTwitchCache(TwitchCacheType.Clip, key, {
		clip: fresh,
		broadcast: rememberClipBroadcast(fresh, cachedValue),
		unavailable: false,
		lastSeenAt: nowIso,
		lastValidatedAt: nowIso,
	} satisfies CachedClipValue);
	return fresh;
}

async function fetchClipPage(ownerId: string, accessToken: string, first: number, after?: string, startedAt?: string, endedAt?: string, featured?: boolean) {
	const url = "https://api.twitch.tv/helix/clips";
	const response = await axios.get<TwitchApiResponse<TwitchClipResponse>>(url, {
		timeout: 15_000,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			"Client-Id": process.env.TWITCH_CLIENT_ID || "",
		},
		params: {
			broadcaster_id: ownerId,
			first,
			after,
			started_at: startedAt,
			ended_at: endedAt,
			is_featured: featured,
		},
	});
	return { clips: response.data.data, cursor: response.data.pagination?.cursor, headers: response.headers as Record<string, unknown> | undefined };
}

async function listEventSubSubscriptions(type?: string): Promise<EventSubSubscription[]> {
	const url = "https://api.twitch.tv/helix/eventsub/subscriptions";
	const token = await getAppAccessToken();

	if (!token) {
		console.error("No app access token found");
		return [];
	}

	const all: EventSubSubscription[] = [];
	let cursor: string | undefined;

	do {
		try {
			const response = await axios.get<TwitchApiResponse<EventSubSubscription>>(url, {
				headers: {
					Authorization: `Bearer ${token.access_token}`,
					/* istanbul ignore next */
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
				params: {
					first: 100,
					type,
					after: cursor,
				},
			});
			all.push(...response.data.data);
			cursor = response.data.pagination?.cursor;
		} catch (error) {
			logTwitchError("Error listing EventSub subscriptions", error);
			break;
		}
	} while (cursor);

	return all;
}

async function deleteEventSubSubscription(id: string): Promise<boolean> {
	const url = "https://api.twitch.tv/helix/eventsub/subscriptions";
	const token = await getAppAccessToken();

	if (!token) {
		console.error("No app access token found");
		return false;
	}

	try {
		await axios.delete(url, {
			headers: {
				Authorization: `Bearer ${token.access_token}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				id,
			},
		});
		return true;
	} catch (error) {
		logTwitchError("Error deleting EventSub subscription", error);
		return false;
	}
}

function matchesEventSubCondition(sub: EventSubSubscription, type: string, conditionMatch: Record<string, string>): boolean {
	/* istanbul ignore next */
	if (sub.type !== type) return false;
	/* istanbul ignore next */
	if (!sub.condition) return false;
	for (const [key, value] of Object.entries(conditionMatch)) {
		/* istanbul ignore next */
		if (sub.condition[key] !== value) return false;
	}
	return true;
}

async function deleteEventSubSubscriptions(targets: EventSubSubscription[]): Promise<number> {
	let deleted = 0;
	for (const target of targets) {
		if (await deleteEventSubSubscription(target.id)) {
			deleted += 1;
		}
	}
	return deleted;
}

async function clearEventSubSubscriptionsByTypeAndCondition({ type, conditionMatch }: { type: string; conditionMatch: Record<string, string> }): Promise<number> {
	const subscriptions = await listEventSubSubscriptions(type);
	const targets = subscriptions.filter((sub) => matchesEventSubCondition(sub, type, conditionMatch));
	return deleteEventSubSubscriptions(targets);
}

/** Removes an existing subscription that still sends to one of this deployment's earlier addresses (TWITCH_EVENTSUB_PREVIOUS_URLS), for example after moving EventSub to Payload Bay, so it can be created again at the current one. Subscriptions at any other address belong to another deployment of the shared Twitch app and stay. Returns whether one was removed. */
async function removeEventSubSubscriptionsAtOtherCallback({ type, conditionMatch, callback }: { type: string; conditionMatch: Record<string, string>; callback: string | undefined }): Promise<boolean> {
	const previousCallbacks = new Set(resolveEventSubPreviousCallbackUrls());
	if (!callback || previousCallbacks.size === 0) return false;
	const subscriptions = (await listEventSubSubscriptions(type)).filter((sub) => matchesEventSubCondition(sub, type, conditionMatch));
	if (subscriptions.some((sub) => sub.transport?.callback === callback)) return false;
	const movable = subscriptions.filter((sub) => sub.transport?.callback && previousCallbacks.has(sub.transport.callback));
	if (movable.length === 0) return false;
	return (await deleteEventSubSubscriptions(movable)) > 0;
}

let appTokenCache: { value: TwitchAppAccessTokenResponse; expiresAt: number } | undefined;
let appTokenPending: Promise<TwitchAppAccessTokenResponse | null> | undefined;

async function getCreatorAppAccessToken(): Promise<TwitchAppAccessTokenResponse | null> {
	if (appTokenCache && appTokenCache.expiresAt > Date.now()) return { ...appTokenCache.value };
	if (!appTokenPending) {
		appTokenPending = getAppAccessToken()
			.then((value) => {
				const lifetime = Number(value?.expires_in) * 1000;
				if (value && Number.isFinite(lifetime) && lifetime > 0) {
					appTokenCache = { value: { ...value }, expiresAt: Date.now() + lifetime - Math.min(60000, lifetime / 10) };
				}
				return value;
			})
			.finally(() => {
				appTokenPending = undefined;
			});
	}
	const value = await appTokenPending;
	return value ? { ...value } : null;
}

async function getCreatorApi<T>(url: string, accessToken: string, params: Record<string, unknown>, retry = true): Promise<AxiosResponse<T>> {
	const appToken = appTokenCache?.value.access_token === accessToken;
	try {
		return await axios.get<T>(url, { headers: { Authorization: `Bearer ${accessToken}`, "Client-Id": process.env.TWITCH_CLIENT_ID || "" }, params });
	} catch (error) {
		if (!axios.isAxiosError(error) || error.response?.status !== 401 || !appToken) throw error;
		if (appTokenCache?.value.access_token === accessToken) appTokenCache = undefined;
		if (!retry) throw error;
		const replacement = await getCreatorAppAccessToken();
		if (!replacement) throw error;
		return getCreatorApi<T>(url, replacement.access_token, params, false);
	}
}

export async function getAppAccessToken(): Promise<TwitchAppAccessTokenResponse | null> {
	const url = "https://id.twitch.tv/oauth2/token";
	try {
		const response = await axios.post<TwitchAppAccessTokenResponse>(url, null, {
			params: {
				/* istanbul ignore next */
				client_id: process.env.TWITCH_CLIENT_ID || "",
				/* istanbul ignore next */
				client_secret: process.env.TWITCH_CLIENT_SECRET || "",
				grant_type: "client_credentials",
			},
		});
		return response.data;
	} catch (error) {
		logTwitchError("Error fetching app access token", error);
		return null;
	}
}

export async function getCreatorTwitchDetails(_username: string, ownerId: string) {
	const token = await getCreatorAppAccessToken();
	if (!token) return { profile: null, live: null };
	const profilePromise = getUsersDetailsBulk({ userIds: [ownerId], accessToken: token.access_token });
	const livePromise = getCreatorApi<TwitchApiResponse<{ id: string; user_id: string; user_name: string; game_name: string; title: string; viewer_count: number; started_at: string; thumbnail_url: string }>>("https://api.twitch.tv/helix/streams", token.access_token, { user_id: ownerId, first: 1 })
		.then((response) => response.data.data[0] ?? null)
		.catch((error) => {
			logTwitchError("Error fetching creator live status", error);
			return null;
		});
	const [profiles, live] = await Promise.all([profilePromise, livePromise]);
	const profile = profiles.find((entry) => entry.id === ownerId) ?? null;
	return { profile, live };
}

export async function getUserDetails(accessToken: string): Promise<TwitchUserResponse | null> {
	const url = "https://api.twitch.tv/helix/users";
	try {
		const response = await axios.get<TwitchApiResponse<TwitchUserResponse>>(url, {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
		});
		/* istanbul ignore next */
		return response.data.data[0] || null;
	} catch (error) {
		logTwitchError("Error fetching user details", error);
		return null;
	}
}

export async function getUsersDetailsBulk({ userIds, userNames, accessToken }: { userIds?: string[]; userNames?: string[]; accessToken: string }): Promise<TwitchUserResponse[]> {
	const url = "https://api.twitch.tv/helix/users";
	const USER_CACHE_TTL_SECONDS = 60 * 60 * 24;
	const ids = userIds ? Array.from(new Set(userIds)) : [];

	try {
		/* istanbul ignore next */
		if ((!userIds || userIds.length === 0) && (!userNames || userNames.length === 0)) {
			return [];
		}

		if (userIds && userNames) {
			console.error("You cannot provide both userIds and userNames");
			return [];
		}

		/* istanbul ignore next */
		if ((userIds?.length ?? 0) > 100 || (userNames?.length ?? 0) > 100) {
			console.error("You cannot provide more than 100 userIds or userNames");
			return [];
		}

		let cachedUsers: TwitchUserResponse[] = [];
		let missingIds = ids;

		/* istanbul ignore next */
		if (ids.length > 0) {
			cachedUsers = await getTwitchCacheBatch<TwitchUserResponse>(TwitchCacheType.User, ids);
			const cachedIds = new Set(cachedUsers.map((u) => u.id));
			missingIds = ids.filter((id) => !cachedIds.has(id));
			if (missingIds.length === 0) return cachedUsers;
		}

		const response = await getCreatorApi<TwitchApiResponse<TwitchUserResponse>>(url, accessToken, missingIds.length > 0 ? { id: missingIds } : { login: userNames });

		const fresh = response.data.data;
		/* istanbul ignore next */
		if (fresh.length > 0) {
			await setTwitchCacheBatch(
				TwitchCacheType.User,
				fresh.map((user) => ({ key: user.id, value: user })),
				USER_CACHE_TTL_SECONDS,
			);
		}

		if (cachedUsers.length > 0) return [...cachedUsers, ...fresh];
		return fresh;
	} catch (error) {
		/* istanbul ignore next */
		if (ids.length > 0) {
			const staleUsers = await getTwitchCacheStaleBatch<TwitchUserResponse>(TwitchCacheType.User, ids);
			if (staleUsers.length > 0) return staleUsers;
		}
		logTwitchError("Error fetching bulk user details", error);
		return [];
	}
}

export async function createChannelReward(userId: string): Promise<TwitchRewardResponse | null> {
	const url = "https://api.twitch.tv/helix/channel_points/custom_rewards";
	try {
		const token = await getAccessToken(userId);
		if (!token) {
			console.error("No access token found for userId:", userId);
			return null;
		}

		const hash = Math.random().toString(36).substring(2, 8);

		const response = await axios.post<TwitchApiResponse<TwitchRewardResponse>>(
			url,
			{
				broadcaster_id: userId,
				title: `Clipify Reward - ${hash}`,
				prompt: "Customize this reward. You can change title, reward cost, and more. This reward requires user input, disabeling will break the functionality.",
				cost: 1,
				is_enabled: false,
				is_user_input_required: true,
			},
			{
				headers: {
					Authorization: `Bearer ${token.accessToken}`,
					/* istanbul ignore next */
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
			},
		);

		/* istanbul ignore next */
		return response.data.data[0] || null;
	} catch (error) {
		logTwitchError("Error fetching channel rewards", error);
		return null;
	}
}

export async function removeChannelReward(rewardId: string, userId: string): Promise<boolean> {
	const url = `https://api.twitch.tv/helix/channel_points/custom_rewards`;
	try {
		const token = await getAccessToken(userId);
		if (!token) {
			console.error("No access token found for userId:", userId);
			return false;
		}

		await axios.delete(url, {
			params: {
				id: rewardId,
				broadcaster_id: userId,
			},
			headers: {
				Authorization: `Bearer ${token.accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
		});
		return true;
	} catch (error) {
		logTwitchError("Error removing channel reward", error);
		return false;
	}
}

export async function verifyToken(user: AuthenticatedUser) {
	const url = "https://id.twitch.tv/oauth2/validate";
	try {
		const token = await getAccessToken(user.id);

		await axios.get(url, {
			headers: {
				Authorization: `Bearer ${token?.accessToken}`,
			},
		});
		return true;
	} catch {
		return false;
	}
}

export async function getTwitchClip(clipId: string, creatorId: string): Promise<null | TwitchClip> {
	const result = await getTwitchClipLookup(clipId, creatorId);
	return result.clip;
}

export async function getTwitchClipLookup(clipId: string, creatorId: string): Promise<{ clip: TwitchClip | null; status: "ok" | "not_found" | "transient_error" }> {
	const url = "https://api.twitch.tv/helix/clips";
	const token = await getAccessTokenInternal(creatorId);

	if (!token) {
		console.error("No access token found for creatorId:", creatorId);
		return { clip: null, status: "transient_error" };
	}

	try {
		const response = await axios.get<TwitchApiResponse<TwitchClipResponse>>(url, {
			headers: {
				Authorization: `Bearer ${token.accessToken}`,
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				id: clipId,
			},
		});
		const clip = response.data.data[0];
		if (!clip) {
			console.error("Clip not found for ID:", clipId);
			return { clip: null, status: "not_found" };
		}
		return { clip, status: "ok" };
	} catch (error) {
		logTwitchError("Error fetching Twitch clip", error);
		return { clip: null, status: "transient_error" };
	}
}

/** Prefer the shared live poll; ask Twitch only while that snapshot is stale. */
async function currentCategoryForOwner(ownerId: string): Promise<string | null> {
	const live = liveStatusFor(await readLiveState(), ownerId, Date.now());
	if (live.state === "live") return live.gameId ?? null;
	if (live.state === "offline") return null;
	const token = await getAccessTokenServer(ownerId);
	return token?.accessToken ? getCurrentCategoryGameId(ownerId, token.accessToken) : null;
}

async function getCurrentCategoryGameId(ownerId: string, accessToken: string): Promise<string | null> {
	const url = "https://api.twitch.tv/helix/streams";
	try {
		const response = await axios.get<TwitchApiResponse<{ game_id: string }>>(url, {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				user_id: ownerId,
				first: 1,
			},
		});

		/* istanbul ignore next */
		return response.data.data[0]?.game_id || null;
	} catch (error) {
		logTwitchError("Error fetching current category", error);
		return null;
	}
}

/** One bounded queued crawl slice; only the clip crawler calls this, never a read path. */
export async function syncOwnerClipCache(ownerId: string, options: ClipCrawlOptions): Promise<ClipCrawlResult> {
	if (!options || !["recent", "backfill"].includes(options.kind) || !Number.isSafeInteger(options.requestBudget) || options.requestBudget < 1 || options.requestBudget > 50) throw new Error("INVALID_CRAWL_OPTIONS");
	const lockClient = await dbPool.connect();
	const lockKey = `clip_sync_owner:${ownerId}`;
	let lockAcquired = false;
	try {
		const lockResult = (await lockClient.query("select pg_try_advisory_lock(hashtext($1)) as locked", [lockKey])) as { rows?: Array<{ locked?: boolean }> };
		lockAcquired = Boolean(lockResult.rows?.[0]?.locked);
		if (!lockAcquired) return { status: "busy" };

		const token = await getAccessTokenInternal(ownerId);
		if (!token) return { status: "unavailable" };

		let ownerBackfillLowerBoundMs = TWITCH_CLIPS_LAUNCH_MS;
		try {
			const ownerLowerBoundResult = (await lockClient.query("select coalesce(twitch_created_at, created_at) as lower_bound from users where id = $1 limit 1", [ownerId])) as { rows?: Array<{ lower_bound?: string | Date | null }> };
			const lowerBoundRaw = ownerLowerBoundResult.rows?.[0]?.lower_bound;
			const parsedLowerBoundMs = lowerBoundRaw ? new Date(lowerBoundRaw).getTime() : Number.NaN;
			if (Number.isFinite(parsedLowerBoundMs)) {
				ownerBackfillLowerBoundMs = Math.max(TWITCH_CLIPS_LAUNCH_MS, parsedLowerBoundMs);
			}
		} catch {
			/* istanbul ignore next */
			ownerBackfillLowerBoundMs = TWITCH_CLIPS_LAUNCH_MS;
		}

		const stateRow = (await lockClient.query(`SELECT value FROM "twitchCache" WHERE type='clip' AND key=$1`, [CLIP_SYNC_STATE_KEY(ownerId)])).rows[0];
		const syncState: ClipSyncState = stateRow ? JSON.parse(stateRow.value) : {};
		const now = Date.now();
		const nextState: ClipSyncState = { ...syncState };
		const rateLimitedUntilMs = nextState.rateLimitedUntil ? Date.parse(nextState.rateLimitedUntil) : Number.NaN;
		if (Number.isFinite(rateLimitedUntilMs)) {
			if (now < rateLimitedUntilMs) return { status: "retry", retryAt: nextState.rateLimitedUntil };
			nextState.rateLimitedUntil = undefined;
		}

		if (options.kind === "backfill" && options.force) restartFinishedHistory(nextState, options.requestMarker);

		let succeeded = true;
		let recentPending = false;
		const slice = createClipSliceGuard();
		const fetchSlicePage = async (...args: Parameters<typeof fetchClipPage>) => {
			const page = await fetchClipPage(...args);
			slice.observe(page.headers);
			return page;
		};
		if (options.kind === "recent") {
			try {
				const force = Boolean(options.force) && (!options.requestMarker || options.requestMarker !== nextState.recentRequestMarker);
				if (options.requestMarker) nextState.recentRequestMarker = options.requestMarker;
				const result = await crawlRecentClips(nextState, { now, budget: options.requestBudget, force, fetch: (start, end, cursor) => fetchSlicePage(ownerId, token.accessToken, 100, cursor, start, end), store: (clips) => upsertClipsByOwner(ownerId, clips, true), shouldStop: slice.shouldStop });
				recentPending = result.pending;
			} catch (error) {
				logTwitchError("Queued recent clip crawl failed", error);
				nextState.rateLimitedUntil = getRateLimitResumeAt(error, now) ?? undefined;
				succeeded = false;
			}
		} else if (!nextState.backfillComplete) {
			try {
				await crawlHistory(nextState, {
					now,
					lowerBound: ownerBackfillLowerBoundMs,
					budget: options.requestBudget,
					maxWindowMs: CLIP_HISTORY_MAX_WINDOW_MS,
					fetch: (request) => fetchSlicePage(ownerId, token.accessToken, 100, request.cursor, request.start, request.end, request.featured),
					store: (clips) => upsertClipsByOwner(ownerId, clips, true),
					shouldStop: slice.shouldStop,
				});
			} catch (error) {
				if (!axios.isAxiosError(error) || error.response?.status !== 429) logTwitchError("Queued clip history crawl failed", error);
				nextState.rateLimitedUntil = getRateLimitResumeAt(error, now) ?? undefined;
				succeeded = false;
			}
		}

		if (JSON.stringify(syncState) !== JSON.stringify(nextState)) {
			await lockClient.query(
				`INSERT INTO "twitchCache"(type,key,value,fetched_at,expires_at) VALUES('clip',$1,$2,now(),NULL)
 ON CONFLICT(type,key) DO UPDATE SET value=excluded.value,fetched_at=excluded.fetched_at,expires_at=NULL`,
				[CLIP_SYNC_STATE_KEY(ownerId), JSON.stringify(nextState)],
			);
		}
		return { status: succeeded ? "completed" : "retry", backfillComplete: Boolean(nextState.backfillComplete), recentPending, retryAt: nextState.rateLimitedUntil ?? slice.pauseUntil(), idleStreak: nextState.recentIdleStreak ?? 0 };
	} finally {
		let discard = false;
		if (lockAcquired) {
			try {
				await lockClient.query("select pg_advisory_unlock(hashtext($1))", [lockKey]);
			} catch {
				discard = true;
			}
		}
		lockClient.release(discard);
	}
}

/* istanbul ignore next */
export async function getCreatorSyncProgress(ownerId: string) {
	const syncState = await getClipSyncState(ownerId);

	const now = Date.now();
	const totalDuration = now - TWITCH_CLIPS_LAUNCH_MS;

	let syncProgress = 0;
	/* istanbul ignore next */
	if (syncState.backfillComplete) {
		/* istanbul ignore next */
		syncProgress = 1; // 100%
		/* istanbul ignore next */
	} else if (syncState.backfillWindowEnd) {
		/* istanbul ignore next */
		const endMs = new Date(syncState.backfillWindowEnd).getTime();
		/* istanbul ignore next */
		if (Number.isFinite(endMs) && totalDuration > 0) {
			// Clamp endMs to now to avoid negative progress when end timestamp is in the future.
			/* istanbul ignore next */
			const effectiveEndMs = Math.min(endMs, now);
			/* istanbul ignore next */
			const progress = (now - effectiveEndMs) / totalDuration;
			/* istanbul ignore next */
			syncProgress = Math.max(0, Math.min(1, progress));
		}
	}

	return {
		syncProgress, // Float between 0.0 and 1.0 (e.g. 0.45 = 45%)
		isSyncComplete: !!syncState.backfillComplete,
		backfillWindowEnd: syncState.backfillWindowEnd ?? null,
	};
}

export async function getOwnClipForceRefreshStatus() {
	const user = await validateAuth(false);
	if (!user) return null;
	const { clipCrawlerStatus } = await import("@/server/clip-cache");
	return clipCrawlerStatus(user.id);
}
export async function forceRefreshOwnClipCache() {
	const user = await validateAuth(false);
	if (!user) throw new Error("Not authenticated");
	const { refreshCreatorClips } = await import("@/server/clip-cache");
	return refreshCreatorClips(user.id);
}

async function getTwitchClipsForOverlay(overlay: Overlay, type?: OverlayType, skipFilter?: boolean, skipSync = false): Promise<TwitchClip[]> {
	const overlayType = type ?? overlay.type;
	let clips: TwitchClip[] = [];

	if (overlayType === "Queue") {
		return clips;
	}

	if (overlayType === OverlayType.Playlist) {
		/* istanbul ignore next */
		if (!overlay.playlistId) return [];
		clips = await getPlaylistRuntimeClipsForOwnerServer(overlay.ownerId, overlay.playlistId);
	} else {
		// Playback reads the cache only; demand pulls the creator's next recent scan forward.
		if (!skipSync) void signalCrawlDemand(overlay.ownerId);
		clips = await readCachedClipsByOwner(overlay.ownerId);
	}

	if (overlayType === OverlayType.Featured) {
		clips = clips.filter((clip) => !!(clip as TwitchClip & { is_featured?: boolean }).is_featured);
	} else if (overlayType !== OverlayType.All && overlayType !== OverlayType.Playlist) {
		const days = Number(overlayType);
		if (Number.isFinite(days) && days > 0) {
			const minTs = Date.now() - days * 24 * 60 * 60 * 1000;
			clips = clips.filter((clip) => {
				const ts = new Date(clip.created_at).getTime();
				return Number.isFinite(ts) && ts >= minTs;
			});
		}
	}

	if (!skipFilter && overlayType !== OverlayType.Playlist) {
		if (overlay.preferCurrentCategory) {
			const currentGameId = await currentCategoryForOwner(overlay.ownerId);
			if (currentGameId) {
				const sameCategoryClips = clips.filter((clip) => clip.game_id === currentGameId);
				/* istanbul ignore next */
				if (sameCategoryClips.length > 0) {
					clips = sameCategoryClips;
				}
			}
		}

		// Filter for duration
		clips = clips.filter((clip) => {
			const clipDuration = clip.duration;
			return clipDuration >= overlay.minClipDuration && clipDuration <= overlay.maxClipDuration;
		});

		// Filter for blacklist words
		clips = clips.filter((clip) => {
			return !isTitleBlocked(clip.title, overlay.blacklistWords);
		});

		// Filter for selected categories
		const allowedCategories = (overlay.categoriesOnly ?? []).map((id) => id.toString().toLowerCase());
		if (allowedCategories.length > 0) {
			clips = clips.filter((clip) => allowedCategories.includes(clip.game_id.toLowerCase()));
		}

		const blockedCategories = (overlay.categoriesBlocked ?? []).map((id) => id.toString().toLowerCase());
		if (blockedCategories.length > 0) {
			clips = clips.filter((clip) => !blockedCategories.includes(clip.game_id.toLowerCase()));
		}

		// Filter for selected clip creators
		/* istanbul ignore next */
		const allowedCreators = (overlay.clipCreatorsOnly ?? []).map((name) => name.toLowerCase());
		if (allowedCreators.length > 0) {
			clips = clips.filter((clip) => allowedCreators.includes(clip.creator_name.toLowerCase()) || allowedCreators.includes(clip.creator_id.toLowerCase()));
		}

		/* istanbul ignore next */
		const blockedCreators = (overlay.clipCreatorsBlocked ?? []).map((name) => name.toLowerCase());
		if (blockedCreators.length > 0) {
			clips = clips.filter((clip) => !blockedCreators.includes(clip.creator_name.toLowerCase()) && !blockedCreators.includes(clip.creator_id.toLowerCase()));
		}

		// Filter for minimum views
		clips = clips.filter((clip) => {
			return clip.view_count >= overlay.minClipViews;
		});

		if (overlay.playbackMode === "top") {
			/* istanbul ignore next */
			clips.sort((a, b) => b.view_count - a.view_count || b.created_at.localeCompare(a.created_at));
		}
	}

	return clips;
}

export async function getTwitchClips(overlay: Overlay, type?: OverlayType, skipFilter?: boolean): Promise<TwitchClip[]> {
	if (!overlay?.ownerId) return [];
	const permission = (type ?? overlay.type) === OverlayType.Playlist ? "playlist:read" : "overlay:read";
	const access = await authorizeCreatorOperation({ creatorId: overlay.ownerId, resourceOwnerId: overlay.ownerId, permission });
	if (!access.allowed) return [];
	return getTwitchClipsForOverlay(overlay, type, skipFilter);
}

/* istanbul ignore next */
export async function getTwitchClipBatch(overlayId: string, overlaySecret?: string, type?: OverlayType, excludeClipIds: string[] = [], count = 50, _skipFilter?: boolean): Promise<TwitchClip[]> {
	// Keep legacy arguments for existing players; only the stored overlay controls selection.
	void type;
	void _skipFilter;
	/* istanbul ignore next */
	const overlay = overlaySecret ? await getOverlayBySecret(overlayId, overlaySecret) : await getOverlayPublic(overlayId);
	/* istanbul ignore next */
	if (!overlay || overlay.status === "paused" || ("ownerDisabled" in overlay && overlay.ownerDisabled)) return [];
	const all = await getTwitchClipsForOverlay(overlay);
	/* istanbul ignore next */
	if (all.length === 0) return [];

	const exclude = new Set(excludeClipIds);
	let candidates = all.filter((clip) => !exclude.has(clip.id));
	if (candidates.length === 0) {
		candidates = all;
	}

	const batchSize = Math.max(1, Math.min(200, count));

	if (overlay.playbackMode === "top") {
		return [...candidates].sort((a, b) => b.view_count - a.view_count || b.created_at.localeCompare(a.created_at)).slice(0, batchSize);
	}

	if (overlay.playbackMode === "smart_shuffle") {
		const remaining = [...candidates];
		const ordered: TwitchClip[] = [];
		const recent: TwitchClip[] = [];
		while (remaining.length > 0 && ordered.length < batchSize) {
			const recentCreatorCounts = new Map<string, number>();
			const recentGameCounts = new Map<string, number>();
			for (const clip of recent.slice(-20)) {
				/* istanbul ignore next */
				const creatorKey = clip.creator_id || clip.creator_name;
				recentCreatorCounts.set(creatorKey, (recentCreatorCounts.get(creatorKey) ?? 0) + 1);
				recentGameCounts.set(clip.game_id, (recentGameCounts.get(clip.game_id) ?? 0) + 1);
			}

			const sortedViews = remaining.map((clip) => clip.view_count).sort((a, b) => a - b);
			/* istanbul ignore next */
			const medianViews = sortedViews.length > 0 ? sortedViews[Math.floor(sortedViews.length / 2)] : 0;
			const maxLogViews = Math.log1p(Math.max(1, ...sortedViews));

			const scored = remaining.map((clip) => {
				/* istanbul ignore next */
				const creatorKey = clip.creator_id || clip.creator_name;
				const creatorPenalty = (recentCreatorCounts.get(creatorKey) ?? 0) * 0.12;
				const gamePenalty = (recentGameCounts.get(clip.game_id) ?? 0) * 0.1;
				const viewScore = Math.log1p(clip.view_count) / maxLogViews;
				const exploreBoost = clip.view_count <= medianViews ? 0.12 : 0;
				const jitter = Math.random() * 0.25;
				const score = Math.max(0.05, 0.58 * viewScore + 0.25 * jitter + exploreBoost - creatorPenalty - gamePenalty);
				return { clip, score };
			});

			const totalWeight = scored.reduce((sum, entry) => sum + entry.score, 0);
			let pick = Math.random() * totalWeight;
			let picked = scored[0]?.clip;
			for (const entry of scored) {
				pick -= entry.score;
				/* istanbul ignore next */
				if (pick <= 0) {
					picked = entry.clip;
					break;
				}
			}

			/* istanbul ignore next */
			if (!picked) break;
			ordered.push(picked);
			recent.push(picked);
			const idx = remaining.findIndex((clip) => clip.id === picked.id);
			if (idx >= 0) remaining.splice(idx, 1);
			else break;
		}
		return ordered;
	}

	if (overlay.playbackMode === PlaybackMode.Order) {
		return [...candidates].slice(0, batchSize);
	}

	return [...candidates]
		.map((clip) => ({ clip, sort: Math.random() }))
		.sort((a, b) => a.sort - b.sort)
		.map((entry) => entry.clip)
		.slice(0, batchSize);
}

const demoClipCache = new Map<string, { clip: TwitchClip | null; expiresAt: number }>();
const demoClipRequests = new Map<string, Promise<{ clip: TwitchClip | null; cacheable: boolean }>>();

export async function getDemoClip(clipId: string): Promise<TwitchClip | null> {
	if (typeof clipId !== "string" || clipId.length > 200 || !/^[A-Za-z0-9_-]+$/.test(clipId)) return null;
	const cached = demoClipCache.get(clipId);
	if (cached && cached.expiresAt > Date.now()) return cached.clip;
	if (cached) demoClipCache.delete(clipId);
	const pending = demoClipRequests.get(clipId);
	if (pending) return (await pending).clip;

	const request = (async () => {
		const visitorLimit = await tryRateLimit({ key: "demo-clip-lookup-visitor", points: 30, duration: 60 });
		if (!visitorLimit.success) return { clip: null, cacheable: false };
		const globalLimit = await tryRateLimit({ key: "demo-clip-lookup-global", points: 120, duration: 60, identifier: "demo" });
		if (!globalLimit.success) return { clip: null, cacheable: false };

		const token = await getAppAccessToken();
		if (!token) {
			console.error("No app access token found");
			return { clip: null, cacheable: false };
		}

		try {
			const response = await axios.get<TwitchApiResponse<TwitchClipResponse>>("https://api.twitch.tv/helix/clips", {
				headers: {
					Authorization: `Bearer ${token.access_token}`,
					/* istanbul ignore next */
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
				params: { id: clipId },
			});
			const clip = response.data.data[0];
			if (!clip || clip.id !== clipId) {
				console.error("Clip not found for ID:", clipId);
				return { clip: null, cacheable: true };
			}
			return { clip, cacheable: true };
		} catch (error) {
			logTwitchError("Error fetching demo Twitch clip", error);
			return { clip: null, cacheable: false };
		}
	})();
	demoClipRequests.set(clipId, request);
	try {
		const result = await request;
		if (result.cacheable) {
			for (const [id, entry] of demoClipCache) if (entry.expiresAt <= Date.now()) demoClipCache.delete(id);
			while (demoClipCache.size >= 500) demoClipCache.delete(demoClipCache.keys().next().value!);
			demoClipCache.set(clipId, { clip: result.clip, expiresAt: Date.now() + (result.clip ? 60_000 : 15_000) });
		}
		return result.clip;
	} finally {
		demoClipRequests.delete(clipId);
	}
}

export async function getAvatar(userId: string, authUserId: string): Promise<string | undefined> {
	const url = "https://api.twitch.tv/helix/users";
	const AVATAR_CACHE_TTL_SECONDS = 60 * 60 * 6;

	const cached = await getTwitchCache<string>(TwitchCacheType.Avatar, userId);
	/* istanbul ignore next */
	if (cached !== null) return cached || undefined;

	/* istanbul ignore next */
	let accessToken = authUserId ? (await getAccessTokenServer(authUserId))?.accessToken : undefined;
	if (!accessToken) {
		const appToken = await getAppAccessToken();
		accessToken = appToken?.access_token;
	}

	if (!accessToken) {
		console.error("No access token found for authUserId:", authUserId);
		return undefined;
	}

	try {
		const response = await axios.get<TwitchApiResponse<TwitchUserResponse>>(url, {
			headers: {
				Authorization: `Bearer ${accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				id: userId,
			},
		});
		/* istanbul ignore next */
		const avatar = response.data.data[0]?.profile_image_url || "";
		await setTwitchCache(TwitchCacheType.Avatar, userId, avatar, AVATAR_CACHE_TTL_SECONDS);
		/* istanbul ignore next */
		return avatar || undefined;
	} catch (error) {
		const stale = await getTwitchCacheStale<string>(TwitchCacheType.Avatar, userId);
		/* istanbul ignore next */
		if (stale !== null) return stale || undefined;
		logTwitchError("Error fetching avatar", error);
		return undefined;
	}
}

export async function getGamesDetailsBulk(gameIds: string[], authUserId: string): Promise<Game[]> {
	if (gameIds.length === 0) return [];
	const GAME_CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;

	const cacheEntries = await getTwitchCacheBatch<Game | null>(
		TwitchCacheType.Game,
		gameIds.map((id) => id),
	);
	const gamesById = new Map<string, Game>();
	for (const cached of cacheEntries) {
		if (cached?.id) gamesById.set(cached.id, cached);
	}
	const missingIds = Array.from(new Set(gameIds.filter((id) => !gamesById.has(id))));

	if (missingIds.length === 0) {
		return gameIds.map((id) => gamesById.get(id)).filter((game): game is Game => !!game);
	}

	/* istanbul ignore next */
	let accessToken = authUserId ? (await getAccessTokenServer(authUserId))?.accessToken : undefined;
	/* istanbul ignore next */
	if (!accessToken) {
		/* istanbul ignore next */
		const appToken = await getAppAccessToken();
		/* istanbul ignore next */
		accessToken = appToken?.access_token;
	}

	/* istanbul ignore next */
	if (!accessToken) {
		/* istanbul ignore next */
		console.error("No access token found for authUserId:", authUserId);
		/* istanbul ignore next */
		return gameIds.map((id) => gamesById.get(id)).filter((game): game is Game => !!game);
	}

	try {
		// Twitch allows up to 100 IDs per request
		const chunks = [];
		for (let i = 0; i < missingIds.length; i += 100) {
			chunks.push(missingIds.slice(i, i + 100));
		}

		for (const chunk of chunks) {
			const response = await axios.get<TwitchApiResponse<Game>>("https://api.twitch.tv/helix/games", {
				timeout: 5000,
				headers: {
					Authorization: `Bearer ${accessToken}`,
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
				params: {
					id: chunk,
				},
			});

			const games = response.data.data;
			for (const game of games) {
				gamesById.set(game.id, game);
			}

			const chunkGamesById = new Map(games.map((g) => [g.id, g]));
			await setTwitchCacheBatch(
				TwitchCacheType.Game,
				/* istanbul ignore next */
				chunk.map((id) => ({ key: id, value: chunkGamesById.get(id) || null })),
				GAME_CACHE_TTL_SECONDS,
			);
		}

		return gameIds.map((id) => gamesById.get(id)).filter((game): game is Game => !!game);
	} catch (error) {
		/* istanbul ignore next */
		logTwitchError("Error fetching bulk game details", error);
		/* istanbul ignore next */
		return gameIds.map((id) => gamesById.get(id)).filter((game): game is Game => !!game);
	}
}

export async function getGameDetails(gameId: string, authUserId: string): Promise<Game | null> {
	const url = "https://api.twitch.tv/helix/games";
	const GAME_CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
	const cacheKey = gameId;

	const cachedEntry = await getTwitchCacheEntry<Game | null>(TwitchCacheType.Game, cacheKey);
	if (cachedEntry.hit) return cachedEntry.value;

	/* istanbul ignore next */
	let accessToken = authUserId ? (await getAccessTokenServer(authUserId))?.accessToken : undefined;
	if (!accessToken) {
		const appToken = await getAppAccessToken();
		accessToken = appToken?.access_token;
	}

	if (!accessToken) {
		console.error("No access token found for authUserId:", authUserId);
		return null;
	}

	try {
		const response = await axios.get<TwitchApiResponse<Game>>(url, {
			timeout: 5000,
			headers: {
				Authorization: `Bearer ${accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				id: gameId,
			},
		});
		/* istanbul ignore next */
		const game = response.data.data[0] || null;
		await setTwitchCache(TwitchCacheType.Game, cacheKey, game, GAME_CACHE_TTL_SECONDS);
		return game;
	} catch (error) {
		const stale = await getTwitchCacheStale<Game | null>(TwitchCacheType.Game, cacheKey);
		if (stale !== null) return stale;
		logTwitchError("Error fetching game details", error);
		return null;
	}
}

export async function getReward(userId: string, rewardId: string): Promise<TwitchReward | null> {
	const url = `https://api.twitch.tv/helix/channel_points/custom_rewards`;
	const token = await getAccessToken(userId);

	if (!token) {
		console.error("No access token found for userId:", userId);
		return null;
	}

	try {
		const response = await axios.get<TwitchApiResponse<TwitchReward>>(url, {
			headers: {
				Authorization: `Bearer ${token.accessToken}`,
				/* istanbul ignore next */
				"Client-Id": process.env.TWITCH_CLIENT_ID || "",
			},
			params: {
				id: rewardId,
				broadcaster_id: userId,
			},
		});
		/* istanbul ignore next */
		return response.data.data[0] || null;
	} catch (error) {
		if (axios.isAxiosError(error) && error.response?.status === 404) {
			throw new Error(REWARD_NOT_FOUND);
		}
		logTwitchError("Error fetching reward", error);
		return null;
	}
}

export async function subscribeToReward(userId: string, rewardId: string): Promise<void> {
	const url = "https://api.twitch.tv/helix/eventsub/subscriptions";
	const token = await getAppAccessToken();

	if (!token) {
		console.error("No app access token found");
		return;
	}

	const eventsubCallback = resolveEventSubCallbackUrl();
	const subscription = {
		type: "channel.channel_points_custom_reward_redemption.add",
		version: "1",
		condition: {
			broadcaster_user_id: userId,
			reward_id: rewardId,
		},
		transport: {
			method: "webhook",
			callback: eventsubCallback,
			secret: process.env.WEBHOOK_SECRET,
		},
	};
	const requestConfig = {
		headers: {
			Authorization: `Bearer ${token.access_token}`,
			/* istanbul ignore next */
			"Client-Id": process.env.TWITCH_CLIENT_ID || "",
		},
	};

	try {
		await axios.post(url, subscription, requestConfig);
	} catch (error) {
		if (axios.isAxiosError(error) && error.response?.status === 429) {
			const shouldAutoClear = (await isPreview()) || process.env.NODE_ENV !== "production" || process.env.TWITCH_EVENTSUB_AUTO_CLEAR === "1";
			if (shouldAutoClear) {
				const deleted = await clearEventSubSubscriptionsByTypeAndCondition({
					type: "channel.channel_points_custom_reward_redemption.add",
					conditionMatch: {
						broadcaster_user_id: userId,
						reward_id: rewardId,
					},
				});

				if (deleted > 0) {
					try {
						await axios.post(url, subscription, requestConfig);
						return;
					} catch (retryError) {
						logTwitchError("Error subscribing to reward after clearing EventSub", retryError);
						return;
					}
				}
			}
		}
		if (axios.isAxiosError(error) && error.response?.status === 409) {
			if (await removeEventSubSubscriptionsAtOtherCallback({ type: subscription.type, conditionMatch: subscription.condition, callback: eventsubCallback })) {
				try {
					await axios.post(url, subscription, requestConfig);
				} catch (retryError) {
					logTwitchError("Error subscribing to reward at the current EventSub address", retryError);
				}
			}
			return;
		}
		logTwitchError("Error subscribing to reward", error);
	}
}

export async function updateRedemptionStatus(userId: string, redemptionId: string, rewardId: string, status: RewardStatus) {
	const url = "https://api.twitch.tv/helix/channel_points/custom_rewards/redemptions";
	const token = await getAccessTokenInternal(userId);

	if (!token) {
		console.error("No app access token found");
		return;
	}

	try {
		await axios.patch(
			url,
			{
				status,
			},
			{
				headers: {
					Authorization: `Bearer ${token.accessToken}`,
					/* istanbul ignore next */
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
				params: {
					id: redemptionId,
					broadcaster_id: userId,
					reward_id: rewardId,
				},
			},
		);
	} catch (error) {
		logTwitchError("Error updating redemption status", error);
	}
}

export async function subscribeToChat(overlayId: string, overlaySecret: string) {
	const overlay = await getOverlayBySecret(overlayId, overlaySecret);
	if (!overlay || overlay.status === "paused") return;
	const userId = overlay.ownerId;
	const limit = await tryRateLimit({ key: "twitch-eventsub-subscribe", points: 2, duration: 60, identifier: userId });
	if (!limit.success) return;
	const url = "https://api.twitch.tv/helix/eventsub/subscriptions";
	const token = await getAppAccessToken();

	if (!token) {
		console.error("No app access token found");
		return;
	}

	const eventsubCallback = resolveEventSubCallbackUrl();
	const subscription = {
		type: "channel.chat.message",
		version: "1",
		condition: {
			broadcaster_user_id: userId,
			/* istanbul ignore next */
			user_id: process.env.TWITCH_USER_ID || "",
		},
		transport: {
			method: "webhook",
			callback: eventsubCallback,
			secret: process.env.WEBHOOK_SECRET,
		},
	};
	const requestConfig = {
		headers: {
			Authorization: `Bearer ${token.access_token}`,
			/* istanbul ignore next */
			"Client-Id": process.env.TWITCH_CLIENT_ID || "",
		},
	};

	try {
		await axios.post(url, subscription, requestConfig);
	} catch (error) {
		if (axios.isAxiosError(error) && error.response?.status === 429) {
			const shouldAutoClear = (await isPreview()) || process.env.NODE_ENV !== "production" || process.env.TWITCH_EVENTSUB_AUTO_CLEAR === "1";
			if (shouldAutoClear) {
				const deleted = await clearEventSubSubscriptionsByTypeAndCondition({
					type: "channel.chat.message",
					conditionMatch: {
						broadcaster_user_id: userId,
						/* istanbul ignore next */
						user_id: process.env.TWITCH_USER_ID || "",
					},
				});

				/* istanbul ignore next */
				if (deleted > 0) {
					try {
						await axios.post(url, subscription, requestConfig);
						return;
					} catch (retryError) {
						logTwitchError("Error subscribing to chat after clearing EventSub", retryError);
						return;
					}
				}
			}
		}
		if (axios.isAxiosError(error) && error.response?.status === 409) {
			if (await removeEventSubSubscriptionsAtOtherCallback({ type: subscription.type, conditionMatch: subscription.condition, callback: eventsubCallback })) {
				try {
					await axios.post(url, subscription, requestConfig);
				} catch (retryError) {
					logTwitchError("Error subscribing to chat at the current EventSub address", retryError);
				}
			}
			return;
		}
		logTwitchError("Error subscribing to chat", error);
	}
}

export async function sendChatMessage(userId: string, message: string) {
	const url = "https://api.twitch.tv/helix/chat/messages";
	const token = await getAppAccessToken();

	if (!token) {
		console.error("No app access token found");
		return;
	}

	try {
		await axios.post(
			url,
			{
				message,
				broadcaster_id: userId,
				/* istanbul ignore next */
				sender_id: process.env.TWITCH_USER_ID || "",
			},
			{
				headers: {
					Authorization: `Bearer ${token.access_token}`,
					/* istanbul ignore next */
					"Client-Id": process.env.TWITCH_CLIENT_ID || "",
				},
			},
		);
	} catch (error) {
		logTwitchError("Error sending chat message", error);
	}
}

export async function handleClip(input: string, broadcasterId: string) {
	const twitchClipRegex = /^https?:\/\/(?:www\.)?twitch\.tv\/(\w+)\/clip\/([A-Za-z0-9_-]+)|^https?:\/\/clips\.twitch\.tv\/([A-Za-z0-9_-]+)/;
	const match = input.match(twitchClipRegex);

	if (!match) {
		console.error("Invalid Twitch clip URL:", input);

		return { errorCode: 1 };
	}

	const clipId = match[2] || match[3];
	if (!clipId) {
		console.error("Could not extract clip ID from URL:", input);

		return { errorCode: 2 };
	}

	const clip = await getTwitchClip(clipId, broadcasterId);

	if (!clip) {
		console.error("Failed to fetch clip", clipId);

		return { errorCode: 3 };
	}

	if (clip.broadcaster_id !== broadcasterId) {
		console.error("Clip does not belong to the specified creator:", broadcasterId);

		return { errorCode: 4 };
	}

	return clip;
}
