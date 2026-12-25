import { getGiftHealth, type GiftHealth } from "@/server/gifts-health";
import { getAutopostHealth, type AutopostHealth } from "@/server/autopost/health";
import { getConversionHealth } from "@/server/conversion-health";
import { getCreatorPresenceHealth, type CreatorPresenceHealth } from "@/server/creator-presence-health";
import { getCacheHealthCounts } from "./cacheHealth";
import { grantAccessNotExpired } from "@/server/entitlements/grant-period";
/* istanbul ignore file */
/* istanbul ignore file */
/* istanbul ignore file */
/* istanbul ignore file */
import { userHealthCounts, overlayHealthCounts, settingsHealthCounts, tokenHealthCounts, runnerHealthCounts, streamHealthCounts, crawlerHealthCounts, notificationHealthCounts } from "./health-counts";
import { db as database, type QueryClient } from "@/db/client";
import { billingSubscriptionItemsTable, billingSubscriptionsTable, entitlementGrantsTable, galleriesTable, modQueueTable, overlaysTable, plausibleStatsCacheTable, playlistClipsTable, playlistsTable, queueTable, runnersTable, settingsTable, streamSessionsTable, twitchCacheTable, usersTable, clipCrawlJobsTable, notificationOutboxTable } from "@/db/schema";
import { account as authAccountTable } from "@/db/auth-schema";
import { getTwitchCacheReadMetricsSnapshot } from "@actions/database";
import { getClipCacheSchedulerStats } from "@lib/clipCacheScheduler";
import { and, count, countDistinct, eq, isNotNull, isNull, lte, sql, inArray } from "drizzle-orm";
import { Entitlement, EntitlementGrantSource, OverlayType, PlaybackMode, Plan, StatusOptions, StreamMode, TwitchCacheType } from "@types";
import { getCreatorAnalyticsRuntimeMetrics } from "@lib/plausibleCreatorAnalytics";

import { getMcpMetricsSnapshot, type McpMetricsSnapshot } from "@/server/mcp/metrics";

import { getMcpClientHealthStats, type McpClientStats } from "@/server/mcp/client-stats";

import { getUserTourHealthStats } from "@/server/user-tour/metrics";

import type { UserTourStats } from "./userTour";

type HealthStatus = "ok" | "degraded" | "down";

type ClipFetchMetrics = {
	v1GraphQL: number;
	v2TwitchApi: number;
	v2FallbackGraphQL: number;
	v2RateLimited: number;
	twitchRateLimitHistory: TwitchRateLimitLog[];
	fallbackReasons: Record<ClipFetchFallbackReason, number>;
};

export type ClipFetchFallbackReason = "missingCredentials" | "disabledAccount" | "refreshFailed" | "missingScope" | "apiRejected" | "apiError" | "rateLimited" | "emptyResponse";

const emptyFallbackReasons = (): Record<ClipFetchFallbackReason, number> => ({ missingCredentials: 0, disabledAccount: 0, refreshFailed: 0, missingScope: 0, apiRejected: 0, apiError: 0, rateLimited: 0, emptyResponse: 0 });

declare global {
	var __clipFetchMetrics: ClipFetchMetrics | undefined;
}

export type TwitchRateLimitLog = {
	broadcasterId: string;
	clipId: string;
	limit: string | null;
	remaining: string | null;
	reset: string | null;
	timestamp: string;
};

function getClipFetchMetricsStore(): ClipFetchMetrics {
	if (!globalThis.__clipFetchMetrics) {
		globalThis.__clipFetchMetrics = {
			v1GraphQL: 0,
			v2TwitchApi: 0,
			v2FallbackGraphQL: 0,
			v2RateLimited: 0,
			twitchRateLimitHistory: [],
			fallbackReasons: emptyFallbackReasons(),
		};
	}
	globalThis.__clipFetchMetrics.fallbackReasons ??= emptyFallbackReasons();
	return globalThis.__clipFetchMetrics;
}

export function incrementClipFetchV1() {
	getClipFetchMetricsStore().v1GraphQL += 1;
}
export function incrementClipFetchV2() {
	getClipFetchMetricsStore().v2TwitchApi += 1;
}
export function incrementClipFetchFallback() {
	getClipFetchMetricsStore().v2FallbackGraphQL += 1;
}
export function incrementClipFetchRateLimited() {
	getClipFetchMetricsStore().v2RateLimited += 1;
}

export function incrementClipFetchFallbackReason(reason: ClipFetchFallbackReason) {
	getClipFetchMetricsStore().fallbackReasons[reason] += 1;
}

export function recordTwitchRateLimit(log: TwitchRateLimitLog) {
	const history = getClipFetchMetricsStore().twitchRateLimitHistory;
	history.unshift(log);
	if (history.length > 50) {
		history.pop();
	}
}

export type InstanceHealthSnapshot = {
	autopost: AutopostHealth;
	gifts: GiftHealth;
	presence: CreatorPresenceHealth;
	conversion: Awaited<ReturnType<typeof getConversionHealth>>;
	onboarding: UserTourStats;
	crawler: Record<keyof ReturnType<typeof crawlerHealthCounts>, number>;
	notifications: Record<keyof ReturnType<typeof notificationHealthCounts>, number>;
	mcp: McpMetricsSnapshot;
	mcpClients: McpClientStats | null;
	status: HealthStatus;
	time: string;
	uptimeSec: number;
	app: {
		env: string;
		version: string;
	};
	counts: {
		users: number;
		usersFree: number;
		usersPaid: number;
		activeUsers24h: number;
		activeUsers7d: number;
		activeUsers30d: number;
		overlaysTotal: number;
		overlaysActive: number;
		overlaysPaused: number;
		activeOverlayOwnersFree: number;
		activeOverlayOwnersPaid: number;
	};
	accounts: {
		disabledUsers: number;
		disabledManual: number;
		disabledAutomatic: number;
		neverLoggedIn: number;
		disabledReasonCounts: Record<string, number>;
	};
	playlists: {
		total: number;
		nonEmpty: number;
		empty: number;
		clipRows: number;
		avgClipsPerPlaylist: number;
		overlaysWithPlaylist: number;
		activeOverlaysWithPlaylist: number;
	};
	rewards: {
		overlaysWithReward: number;
		activeOverlaysWithReward: number;
		uniqueRewardIds: number;
		ownersWithReward: number;
	};
	overlayConfig: {
		byType: Record<string, number>;
		byPlaybackMode: Record<string, number>;
	};
	newsletter: {
		settingsRows: number;
		optedIn: number;
		optedOut: number;
		consentSourceCounts: Record<string, number>;
		optedOutSourceCounts: Record<string, number>;
	};
	community: {
		totalUsers: number;
		optedInUsers: number;
		optedOutUsers: number;
		optInRate: number;
	};
	galleries?: {
		total: number;
		published: number;
		draft: number;
		owners: number;
		curated: number;
		live: number;
		orphanedCurated: number;
		byLayout: Record<string, number>;
	};
	creatorPages?: {
		discoverable: number;
		unlisted: number;
		disabled: number;
		showBio: number;
	};
	analyticsCache?: {
		entries: number;
		valid: number;
		expired: number;
		entriesWithErrors: number;
		hits: number;
		misses: number;
		hitRate: number;
		apiRequests: number;
		apiFailures: number;
		rateLimited: number;
		staleFallbacks: number;
		deliveryAttempts: number;
		deliverySucceeded: number;
		deliveryFailed: number;
		deliveryRetries: number;
		averageLatencyMs: number;
		lastFetchAt: string | null;
	};
	queues: {
		clipQueueDepth: number;
		modQueueDepth: number;
	};
	clips: {
		fallbackReasons: Record<ClipFetchFallbackReason, number>;
		fetches: {
			v1GraphQL: number;
			v2TwitchApi: number;
			v2FallbackGraphQL: number;
			v2RateLimited: number;
		};
	};
	twitchRateLimit: {
		history: TwitchRateLimitLog[];
	};
	auth: {
		tokenRows: number;
		expiredTokens: number;
		expiringIn24h: number;
		readyForTwitchApiUsers: number;
	};
	entitlements: {
		activeGrantUsers: number;
		activeGrantUsersOnFree: number;
		activeGrantCount: number;
		effectiveProUsersEstimate: number;
		grantsBySource: Record<string, number>;
		grantsByEntitlement: Record<string, number>;
	};
	billing: {
		payingSubscriptions: number;
		trialSubscriptions: number;
		paymentProblemSubscriptions: number;
		cancelingSubscriptions: number;
		activeSubscriptions: number;
	};
	runners: {
		total: number;
		online: number;
		offline: number;
		owners: number;
		streamSessionsTotal: number;
		streamsDesiredRunning: number;
		streamsActuallyRunning: number;
		streamsErrored: number;
		byOs: Record<string, number>;
		byVersion: Record<string, number>;
		byMode: Record<StreamMode, number>;
		byDestination: Record<RunnerDestination, number>;
		byModeAndDestination: Record<StreamMode, Record<RunnerDestination, number>>;
	};
	cache: {
		entriesTotal: number;
		clipEntries: number;
		avatarEntries: number;
		gameEntries: number;
		unavailableClips: number;
		clipSyncStates: number;
		clipSyncComplete: number;
		backfillCompleteRatio: number;
		staleValidatedClips: number;
		globalReadHitRate: number;
		globalReadTotal: number;
		globalReadHits: number;
		globalReadMisses: number;
		globalStaleHits: number;
		cacheReadMetricsStartedAt: string;
		lastCacheReadAt: string | null;
	};
	scheduler: {
		clipCache: ReturnType<typeof getClipCacheSchedulerStats>;
	};
	db: {
		ok: boolean;
		pingMs: number;
		healthAggregationMs: number;
	};
};

type RunnerDestination = "youtube" | "twitch" | "custom";

const runnerDestinations: RunnerDestination[] = ["youtube", "twitch", "custom"];

function emptyDestinationCounts(): Record<RunnerDestination, number> {
	return { youtube: 0, twitch: 0, custom: 0 };
}

async function countRows(db: QueryClient, table: typeof usersTable | typeof overlaysTable | typeof playlistsTable) {
	const result = await db.select({ count: count() }).from(table).execute();
	return Number(result[0]?.count ?? 0);
}

async function buildInstanceHealthSnapshot<TExclude extends keyof InstanceHealthSnapshot = never>(db: QueryClient, options?: { exclude?: TExclude[] }): Promise<Omit<InstanceHealthSnapshot, TExclude>> {
	const started = Date.now();
	const dbPingStarted = Date.now();
	await db.execute(sql`select 1`);
	const dbPingMs = Date.now() - dbPingStarted;
	const now = new Date();
	const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
	const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
	const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
	const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const [userCounts] = await db
		.select(userHealthCounts(dayAgo, weekAgo, monthAgo))
		.from(usersTable)
		.execute();
	const usersTotal = Number(userCounts?.total ?? 0);
	const activeUsers24h = Number(userCounts?.active24h ?? 0);
	const activeUsers7d = Number(userCounts?.active7d ?? 0);
	const activeUsers30d = Number(userCounts?.active30d ?? 0);
	const disabledUsers = Number(userCounts?.disabled ?? 0);
	const disabledManual = Number(userCounts?.manual ?? 0);
	const disabledAutomatic = Number(userCounts?.automatic ?? 0);
	const neverLoggedIn = Number(userCounts?.neverLoggedIn ?? 0);
	const [overlayCounts] = await db.select(overlayHealthCounts()).from(overlaysTable).execute();
	const overlaysTotal = Number(overlayCounts?.total ?? 0);
	const overlaysActive = Number(overlayCounts?.active ?? 0);
	const overlaysPaused = Number(overlayCounts?.paused ?? 0);
	const disabledReasonRows = await db.select({ reason: usersTable.disabledReason, count: count() }).from(usersTable).where(eq(usersTable.disabled, true)).groupBy(usersTable.disabledReason).execute();
	const disabledReasonCounts = disabledReasonRows.reduce<Record<string, number>>((acc, row) => {
		acc[(row.reason ?? "unknown").trim() || "unknown"] = Number(row.count ?? 0);
		return acc;
	}, {});

	const usersByPlan = await db
		.select({
			plan: usersTable.plan,
			count: count(),
		})
		.from(usersTable)
		.groupBy(usersTable.plan)
		.execute();
	const freeUsers = Number(usersByPlan.find((row) => row.plan === Plan.Free)?.count ?? 0);
	const paidUsers = Number(usersByPlan.find((row) => row.plan === Plan.Pro)?.count ?? 0);

	const activeGrants = await db
		.select({
			source: entitlementGrantsTable.source,
			entitlement: entitlementGrantsTable.entitlement,
			count: count(),
		})
		.from(entitlementGrantsTable)
		.where(and(isNull(entitlementGrantsTable.revokedAt), lte(entitlementGrantsTable.startsAt, sql`now()`), grantAccessNotExpired(sql`now()`)))
		.groupBy(entitlementGrantsTable.source, entitlementGrantsTable.entitlement)
		.execute();

	const activeGrantUsersResult = await db
		.select({ count: countDistinct(entitlementGrantsTable.userId) })
		.from(entitlementGrantsTable)
		.where(and(eq(entitlementGrantsTable.entitlement, Entitlement.ProAccess), isNull(entitlementGrantsTable.revokedAt), lte(entitlementGrantsTable.startsAt, sql`now()`), grantAccessNotExpired(sql`now()`), isNotNull(entitlementGrantsTable.userId)))
		.execute();
	const activeGrantUsers = Number(activeGrantUsersResult[0]?.count ?? 0);

	const activeGrantUsersOnFreeResult = await db
		.select({ count: countDistinct(entitlementGrantsTable.userId) })
		.from(entitlementGrantsTable)
		.innerJoin(usersTable, eq(entitlementGrantsTable.userId, usersTable.id))
		.where(and(eq(entitlementGrantsTable.entitlement, Entitlement.ProAccess), isNull(entitlementGrantsTable.revokedAt), lte(entitlementGrantsTable.startsAt, sql`now()`), grantAccessNotExpired(sql`now()`), isNotNull(entitlementGrantsTable.userId), eq(usersTable.plan, Plan.Free)))
		.execute();
	const activeGrantUsersOnFree = Number(activeGrantUsersOnFreeResult[0]?.count ?? 0);
	const activeGrantCount = activeGrants.reduce((sum, row) => sum + Number(row.count ?? 0), 0);
	const effectiveProUsersEstimate = paidUsers + activeGrantUsersOnFree;

	const activeOverlayOwnersByPlanRows = await db
		.select({
			plan: usersTable.plan,
			count: countDistinct(overlaysTable.ownerId),
		})
		.from(overlaysTable)
		.innerJoin(usersTable, eq(overlaysTable.ownerId, usersTable.id))
		.where(eq(overlaysTable.status, StatusOptions.Active))
		.groupBy(usersTable.plan)
		.execute();
	const activeOverlayOwnersFree = Number(activeOverlayOwnersByPlanRows.find((row) => row.plan === Plan.Free)?.count ?? 0);
	const activeOverlayOwnersPaid = Number(activeOverlayOwnersByPlanRows.find((row) => row.plan === Plan.Pro)?.count ?? 0);

	const playlistsTotal = await countRows(db, playlistsTable);
	const [playlistCounts] = await db
		.select({ total: count(), nonEmpty: countDistinct(playlistClipsTable.playlistId) })
		.from(playlistClipsTable)
		.execute();
	const playlistClipRows = [{ count: Number(playlistCounts?.total ?? 0) }];
	const nonEmptyPlaylistsRows = [{ count: Number(playlistCounts?.nonEmpty ?? 0) }];
	const overlaysWithPlaylistRows = [{ count: Number(overlayCounts?.withPlaylist ?? 0) }];
	const activeOverlaysWithPlaylistRows = [{ count: Number(overlayCounts?.activeWithPlaylist ?? 0) }];
	const playlistClipCount = Number(playlistClipRows[0]?.count ?? 0);
	const nonEmptyPlaylists = Number(nonEmptyPlaylistsRows[0]?.count ?? 0);
	const emptyPlaylists = Math.max(0, playlistsTotal - nonEmptyPlaylists);
	const overlaysWithPlaylist = Number(overlaysWithPlaylistRows[0]?.count ?? 0);
	const activeOverlaysWithPlaylist = Number(activeOverlaysWithPlaylistRows[0]?.count ?? 0);
	const avgClipsPerPlaylist = playlistsTotal > 0 ? playlistClipCount / playlistsTotal : 0;

	const overlaysWithRewardRows = [{ count: Number(overlayCounts?.withReward ?? 0) }];
	const activeOverlaysWithRewardRows = [{ count: Number(overlayCounts?.activeWithReward ?? 0) }];
	const uniqueRewardIdsRows = [{ count: Number(overlayCounts?.uniqueRewards ?? 0) }];
	const ownersWithRewardRows = [{ count: Number(overlayCounts?.rewardOwners ?? 0) }];
	const [overlaysByTypeRows, overlaysByPlaybackModeRows] = await Promise.all([
		db
			.select({
				type: overlaysTable.type,
				count: count(),
			})
			.from(overlaysTable)
			.groupBy(overlaysTable.type)
			.execute(),
		db
			.select({
				mode: overlaysTable.playbackMode,
				count: count(),
			})
			.from(overlaysTable)
			.groupBy(overlaysTable.playbackMode)
			.execute(),
	]);

	const overlayTypeCounts = Object.values(OverlayType).reduce<Record<string, number>>((acc, type) => {
		acc[type] = Number(overlaysByTypeRows.find((row) => row.type === type)?.count ?? 0);
		return acc;
	}, {});
	const playbackModeCounts = Object.values(PlaybackMode).reduce<Record<string, number>>((acc, mode) => {
		acc[mode] = Number(overlaysByPlaybackModeRows.find((row) => row.mode === mode)?.count ?? 0);
		return acc;
	}, {});

	const [settingsCounts] = await db.select(settingsHealthCounts()).from(settingsTable).execute();
	const settingsRows = [{ count: Number(settingsCounts?.total ?? 0) }];
	const optedInRows = [{ count: Number(settingsCounts?.optedIn ?? 0) }];
	const optedOutRows = [{ count: Number(settingsCounts?.optedOut ?? 0) }];
	const communityOptedInRows = [{ count: Number(settingsCounts?.community ?? 0) }];
	const [newsletterConsentSourceRows, optedOutSourceRows] = await Promise.all([
		db
			.select({
				source: settingsTable.marketingOptInSource,
				count: count(),
			})
			.from(settingsTable)
			.groupBy(settingsTable.marketingOptInSource)
			.execute(),
		db
			.select({
				source: settingsTable.marketingOptInSource,
				count: count(),
			})
			.from(settingsTable)
			.where(eq(settingsTable.marketingOptIn, false))
			.groupBy(settingsTable.marketingOptInSource)
			.execute(),
	]);
	const consentSourceCounts = newsletterConsentSourceRows.reduce<Record<string, number>>((acc, row) => {
		acc[row.source ?? "unknown"] = Number(row.count ?? 0);
		return acc;
	}, {});
	const optedOutSourceCounts = optedOutSourceRows.reduce<Record<string, number>>((acc, row) => {
		acc[row.source ?? "unknown"] = Number(row.count ?? 0);
		return acc;
	}, {});
	const communityOptedInUsers = Number(communityOptedInRows[0]?.count ?? 0);
	const communityOptedOutUsers = Math.max(0, usersTotal - communityOptedInUsers);
	const communityOptInRate = usersTotal > 0 ? communityOptedInUsers / usersTotal : 0;

	const [clipQueueRows, modQueueRows] = await Promise.all([db.select({ count: count() }).from(queueTable).execute(), db.select({ count: count() }).from(modQueueTable).execute()]);

	const [tokenCounts] = await db.select(tokenHealthCounts(now, in24h)).from(authAccountTable).where(eq(authAccountTable.providerId, "twitch")).execute();
	const tokenRows = [{ count: Number(tokenCounts?.total ?? 0) }];
	const expiredTokensRows = [{ count: Number(tokenCounts?.expired ?? 0) }];
	const expiringIn24hRows = [{ count: Number(tokenCounts?.expiring ?? 0) }];
	const readyForTwitchApiUsersRows = [{ count: Number(tokenCounts?.ready ?? 0) }];

	const grantsBySource = Object.values(EntitlementGrantSource).reduce<Record<string, number>>((acc, source) => {
		acc[source] = Number(activeGrants.filter((row) => row.source === source).reduce((sum, row) => sum + Number(row.count ?? 0), 0));
		return acc;
	}, {});
	const grantsByEntitlement = Object.values(Entitlement).reduce<Record<string, number>>((acc, entitlement) => {
		acc[entitlement] = Number(activeGrants.filter((row) => row.entitlement === entitlement).reduce((sum, row) => sum + Number(row.count ?? 0), 0));
		return acc;
	}, {});

	const streamDestination = sql<RunnerDestination>`case
		when lower(${streamSessionsTable.rtmpUrl}) ~ '^rtmps?://(?:[^/@]+@)?(?:[^/:@]+\.)*youtube\.com(?::[0-9]+)?(?:/|$)' then 'youtube'
		when lower(${streamSessionsTable.rtmpUrl}) ~ '^rtmps?://(?:[^/@]+@)?(?:[^/:@]+\.)*twitch\.tv(?::[0-9]+)?(?:/|$)' then 'twitch'
		else 'custom'
	end`;
	const [runnerCounts] = await db.select(runnerHealthCounts()).from(runnersTable).execute();
	const [streamCounts] = await db.select(streamHealthCounts()).from(streamSessionsTable).execute();
	const runnerCountRows = [{ count: Number(runnerCounts?.total ?? 0) }];
	const onlineRunnerRows = [{ count: Number(runnerCounts?.online ?? 0) }];
	const runnerOwnerRows = [{ count: Number(runnerCounts?.owners ?? 0) }];
	const streamCountRows = [{ count: Number(streamCounts?.total ?? 0) }];
	const desiredRunningRows = [{ count: Number(streamCounts?.desiredRunning ?? 0) }];
	const actualRunningRows = [{ count: Number(streamCounts?.actualRunning ?? 0) }];
	const streamErrorRows = [{ count: Number(streamCounts?.errors ?? 0) }];
	const [billingItems, runnersByOsRows, runnersByVersionRows, streamsByModeAndDestinationRows] = await Promise.all([
		db.select({ subscriptionId: billingSubscriptionsTable.id, productKey: billingSubscriptionItemsTable.productKey, status: billingSubscriptionsTable.status, cancelAtPeriodEnd: billingSubscriptionsTable.cancelAtPeriodEnd, unitAmount: billingSubscriptionItemsTable.unitAmount, interval: billingSubscriptionItemsTable.billingInterval }).from(billingSubscriptionItemsTable).innerJoin(billingSubscriptionsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id)),
		db.select({ value: runnersTable.osInfo, count: count() }).from(runnersTable).groupBy(runnersTable.osInfo),
		db.select({ value: runnersTable.version, count: count() }).from(runnersTable).groupBy(runnersTable.version),
		db.select({ mode: streamSessionsTable.mode, destination: streamDestination, count: count() }).from(streamSessionsTable).groupBy(streamSessionsTable.mode, streamDestination),
	]);
	const activeBillingStatuses = new Set(["active", "trialing", "past_due"]);
	const byOs = Object.fromEntries(runnersByOsRows.map((row) => [row.value ?? "unknown", Number(row.count ?? 0)]));
	const byVersion = Object.fromEntries(runnersByVersionRows.map((row) => [row.value ?? "unknown", Number(row.count ?? 0)]));
	const byMode: Record<StreamMode, number> = { [StreamMode.AlwaysOn]: 0, [StreamMode.Failsafe]: 0 };
	const byDestination = emptyDestinationCounts();
	const byModeAndDestination: Record<StreamMode, Record<RunnerDestination, number>> = {
		[StreamMode.AlwaysOn]: emptyDestinationCounts(),
		[StreamMode.Failsafe]: emptyDestinationCounts(),
	};
	for (const row of streamsByModeAndDestinationRows) {
		if (!Object.values(StreamMode).includes(row.mode) || !runnerDestinations.includes(row.destination)) continue;
		const value = Number(row.count ?? 0);
		byMode[row.mode] += value;
		byDestination[row.destination] += value;
		byModeAndDestination[row.mode][row.destination] += value;
	}

	const cacheTotals = await getCacheHealthCounts(db, now);

	const cacheTotalEntries = cacheTotals.reduce((sum, row) => sum + Number(row.count ?? 0), 0);
	const clipEntries = Number(cacheTotals.find((row) => row.type === TwitchCacheType.Clip)?.count ?? 0);
	const avatarEntries = Number(cacheTotals.find((row) => row.type === TwitchCacheType.Avatar)?.count ?? 0);
	const gameEntries = Number(cacheTotals.find((row) => row.type === TwitchCacheType.Game)?.count ?? 0);

	const clipSyncProgressRows = await db
		.select({
			states: countDistinct(overlaysTable.ownerId),
			complete: sql<number>`count(distinct ${overlaysTable.ownerId}) filter (where coalesce((${twitchCacheTable.value}::jsonb ->> 'backfillComplete')::boolean, false))`,
		})
		.from(overlaysTable)
		.innerJoin(usersTable, eq(usersTable.id, overlaysTable.ownerId))
		.leftJoin(twitchCacheTable, and(eq(twitchCacheTable.type, TwitchCacheType.Clip), eq(twitchCacheTable.key, sql`'clip-sync:' || ${overlaysTable.ownerId}`)))
		.where(and(eq(overlaysTable.status, StatusOptions.Active), eq(usersTable.disabled, false)))
		.execute();

	const clipCounts = cacheTotals.find((row) => row.type === TwitchCacheType.Clip);
	const unavailableClips = Number(clipCounts?.unavailable ?? 0);
	const staleValidatedClips = Number(clipCounts?.staleValidated ?? 0);
	const clipSyncStates = Number(clipSyncProgressRows[0]?.states ?? 0);
	const clipSyncCompleteCount = Number(clipSyncProgressRows[0]?.complete ?? 0);
	const backfillCompleteRatio = clipSyncStates > 0 ? clipSyncCompleteCount / clipSyncStates : 0;

	const scheduler = getClipCacheSchedulerStats();
	const cacheReads = await getTwitchCacheReadMetricsSnapshot();
	const clipFetchMetrics = getClipFetchMetricsStore();
	const [galleryRows, galleryLayoutRows, creatorPageRows, analyticsCacheRows] = await Promise.all([
		db
			.select({ total: count(), published: sql<number>`count(*) filter (where ${galleriesTable.published} = true)`, owners: countDistinct(galleriesTable.ownerId), curated: sql<number>`count(*) filter (where ${galleriesTable.source} = 'curated')`, live: sql<number>`count(*) filter (where ${galleriesTable.source} = 'live')`, orphaned: sql<number>`count(*) filter (where ${galleriesTable.source} = 'curated' and ${galleriesTable.playlistId} is null)` })
			.from(galleriesTable)
			.execute(),
		db.select({ layout: galleriesTable.layout, count: count() }).from(galleriesTable).groupBy(galleriesTable.layout).execute(),
		db
			.select({
				discoverable: sql<number>`count(*) filter (where ${settingsTable.creatorPageEnabled} = true and (${settingsTable.creatorPageVisibility} = 'discoverable' or (${settingsTable.creatorPageVisibility} is null and ${settingsTable.showOnCommunityPage} = true)))`,
				unlisted: sql<number>`count(*) filter (where ${settingsTable.creatorPageEnabled} = true and (${settingsTable.creatorPageVisibility} = 'unlisted' or (${settingsTable.creatorPageVisibility} is null and ${settingsTable.showOnCommunityPage} = false)))`,
				disabled: sql<number>`count(*) filter (where ${settingsTable.creatorPageEnabled} = false)`,
				showBio: sql<number>`count(*) filter (where ${settingsTable.creatorPageEnabled} = true and ${settingsTable.creatorPageShowBio} = true)`,
			})
			.from(settingsTable)
			.execute(),
		db
			.select({ entries: count(), valid: sql<number>`count(*) filter (where ${plausibleStatsCacheTable.expiresAt} > now())`, expired: sql<number>`count(*) filter (where ${plausibleStatsCacheTable.expiresAt} <= now())`, errors: sql<number>`count(*) filter (where ${plausibleStatsCacheTable.lastErrorAt} is not null)` })
			.from(plausibleStatsCacheTable)
			.execute(),
	]);
	const galleryAggregate = galleryRows[0];
	const creatorAggregate = creatorPageRows[0];
	const analyticsAggregate = analyticsCacheRows[0];
	const analyticsRuntime = getCreatorAnalyticsRuntimeMetrics();
	const crawlerFields = crawlerHealthCounts(now);
	const notificationFields = notificationHealthCounts(now);
	const [[crawlerCounts], [notificationCounts]] = await Promise.all([
		db.select(crawlerFields).from(clipCrawlJobsTable).innerJoin(usersTable, eq(usersTable.id, clipCrawlJobsTable.creatorId)).where(eq(usersTable.disabled, false)).execute(),
		db
			.select(notificationFields)
			.from(notificationOutboxTable)
			.where(inArray(notificationOutboxTable.status, ["pending", "retry", "claimed", "dead"]))
			.execute(),
	]);
	const numericCounts = <T extends Record<string, unknown>>(fields: T, row: Record<string, unknown> | undefined): Record<keyof T, number> => Object.fromEntries(Object.keys(fields).map((key) => [key, Number(row?.[key] ?? 0)])) as Record<keyof T, number>;
	const mcpClients = await getMcpClientHealthStats(db).catch(() => null);
	const onboarding = await getUserTourHealthStats(db, usersTotal);
	const conversion = await getConversionHealth(db, now);
	const presence = await getCreatorPresenceHealth(db, usersTotal - disabledUsers);
	const autopost = await getAutopostHealth(db, now);
	const gifts = await getGiftHealth(db, now);
	const healthAggregationMs = Date.now() - started;

	let status: HealthStatus = "ok";
	if (dbPingMs > 2000 || healthAggregationMs > 2000 || (scheduler.totalRuns > 0 && scheduler.totalFailures / scheduler.totalRuns > 0.15)) status = "degraded";
	if (dbPingMs > 5000 || healthAggregationMs > 5000) status = "down";

	const health = {
		autopost,
		gifts,
		presence,
		conversion,
		onboarding,
		crawler: numericCounts(crawlerFields, crawlerCounts),
		notifications: numericCounts(notificationFields, notificationCounts),
		mcp: getMcpMetricsSnapshot(),
		mcpClients,
		status,
		time: now.toISOString(),
		uptimeSec: Math.floor(process.uptime()),
		app: {
			env: process.env.NODE_ENV ?? "unknown",
			version: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.RAILWAY_GIT_COMMIT_SHA ?? "dev",
		},
		counts: {
			users: usersTotal,
			usersFree: freeUsers,
			usersPaid: paidUsers,
			activeUsers24h,
			activeUsers7d,
			activeUsers30d,
			overlaysTotal,
			overlaysActive,
			overlaysPaused,
			activeOverlayOwnersFree,
			activeOverlayOwnersPaid,
		},
		accounts: {
			disabledUsers,
			disabledManual,
			disabledAutomatic,
			neverLoggedIn,
			disabledReasonCounts,
		},
		playlists: {
			total: playlistsTotal,
			nonEmpty: nonEmptyPlaylists,
			empty: emptyPlaylists,
			clipRows: playlistClipCount,
			avgClipsPerPlaylist,
			overlaysWithPlaylist,
			activeOverlaysWithPlaylist,
		},
		rewards: {
			overlaysWithReward: Number(overlaysWithRewardRows[0]?.count ?? 0),
			activeOverlaysWithReward: Number(activeOverlaysWithRewardRows[0]?.count ?? 0),
			uniqueRewardIds: Number(uniqueRewardIdsRows[0]?.count ?? 0),
			ownersWithReward: Number(ownersWithRewardRows[0]?.count ?? 0),
		},
		overlayConfig: {
			byType: overlayTypeCounts,
			byPlaybackMode: playbackModeCounts,
		},
		newsletter: {
			settingsRows: Number(settingsRows[0]?.count ?? 0),
			optedIn: Number(optedInRows[0]?.count ?? 0),
			optedOut: Number(optedOutRows[0]?.count ?? 0),
			consentSourceCounts,
			optedOutSourceCounts,
		},
		community: {
			totalUsers: usersTotal,
			optedInUsers: communityOptedInUsers,
			optedOutUsers: communityOptedOutUsers,
			optInRate: communityOptInRate,
		},
		galleries: {
			total: Number(galleryAggregate?.total ?? 0),
			published: Number(galleryAggregate?.published ?? 0),
			draft: Math.max(0, Number(galleryAggregate?.total ?? 0) - Number(galleryAggregate?.published ?? 0)),
			owners: Number(galleryAggregate?.owners ?? 0),
			curated: Number(galleryAggregate?.curated ?? 0),
			live: Number(galleryAggregate?.live ?? 0),
			orphanedCurated: Number(galleryAggregate?.orphaned ?? 0),
			byLayout: Object.fromEntries(galleryLayoutRows.map((row) => [row.layout, Number(row.count ?? 0)])),
		},
		creatorPages: {
			discoverable: Number(creatorAggregate?.discoverable ?? 0),
			unlisted: Number(creatorAggregate?.unlisted ?? 0),
			disabled: Number(creatorAggregate?.disabled ?? 0),
			showBio: Number(creatorAggregate?.showBio ?? 0),
		},
		analyticsCache: {
			entries: Number(analyticsAggregate?.entries ?? 0),
			valid: Number(analyticsAggregate?.valid ?? 0),
			expired: Number(analyticsAggregate?.expired ?? 0),
			entriesWithErrors: Number(analyticsAggregate?.errors ?? 0),
			hits: analyticsRuntime.hits,
			misses: analyticsRuntime.misses,
			hitRate: analyticsRuntime.hitRate,
			apiRequests: analyticsRuntime.apiRequests,
			apiFailures: analyticsRuntime.apiFailures,
			rateLimited: analyticsRuntime.rateLimited,
			staleFallbacks: analyticsRuntime.staleFallbacks,
			deliveryAttempts: analyticsRuntime.deliveryAttempts ?? 0,
			deliverySucceeded: analyticsRuntime.deliverySucceeded ?? 0,
			deliveryFailed: analyticsRuntime.deliveryFailed ?? 0,
			deliveryRetries: analyticsRuntime.deliveryRetries ?? 0,
			averageLatencyMs: analyticsRuntime.averageLatencyMs,
			lastFetchAt: analyticsRuntime.lastFetchAt,
		},
		queues: {
			clipQueueDepth: Number(clipQueueRows[0]?.count ?? 0),
			modQueueDepth: Number(modQueueRows[0]?.count ?? 0),
		},
		clips: {
			fallbackReasons: { ...clipFetchMetrics.fallbackReasons },
			fetches: {
				v1GraphQL: clipFetchMetrics.v1GraphQL,
				v2TwitchApi: clipFetchMetrics.v2TwitchApi,
				v2FallbackGraphQL: clipFetchMetrics.v2FallbackGraphQL,
				v2RateLimited: clipFetchMetrics.v2RateLimited,
			},
		},
		twitchRateLimit: {
			history: clipFetchMetrics.twitchRateLimitHistory,
		},
		auth: {
			tokenRows: Number(tokenRows[0]?.count ?? 0),
			expiredTokens: Number(expiredTokensRows[0]?.count ?? 0),
			expiringIn24h: Number(expiringIn24hRows[0]?.count ?? 0),
			readyForTwitchApiUsers: Number(readyForTwitchApiUsersRows[0]?.count ?? 0),
		},
		entitlements: {
			activeGrantUsers,
			activeGrantUsersOnFree,
			activeGrantCount,
			effectiveProUsersEstimate,
			grantsBySource,
			grantsByEntitlement,
		},
		billing: {
			activeSubscriptions: new Set(billingItems.filter((item) => activeBillingStatuses.has(item.status)).map((item) => item.subscriptionId)).size,
			payingSubscriptions: new Set(billingItems.filter((item) => item.status === "active" && Number(item.unitAmount) > 0).map((item) => item.subscriptionId)).size,
			trialSubscriptions: new Set(billingItems.filter((item) => item.status === "trialing").map((item) => item.subscriptionId)).size,
			paymentProblemSubscriptions: new Set(billingItems.filter((item) => ["past_due", "unpaid"].includes(item.status)).map((item) => item.subscriptionId)).size,
			cancelingSubscriptions: new Set(billingItems.filter((item) => item.cancelAtPeriodEnd && activeBillingStatuses.has(item.status)).map((item) => item.subscriptionId)).size,
		},
		runners: {
			total: Number(runnerCountRows[0]?.count ?? 0),
			online: Number(onlineRunnerRows[0]?.count ?? 0),
			offline: Math.max(0, Number(runnerCountRows[0]?.count ?? 0) - Number(onlineRunnerRows[0]?.count ?? 0)),
			owners: Number(runnerOwnerRows[0]?.count ?? 0),
			streamSessionsTotal: Number(streamCountRows[0]?.count ?? 0),
			streamsDesiredRunning: Number(desiredRunningRows[0]?.count ?? 0),
			streamsActuallyRunning: Number(actualRunningRows[0]?.count ?? 0),
			streamsErrored: Number(streamErrorRows[0]?.count ?? 0),
			byOs,
			byVersion,
			byMode,
			byDestination,
			byModeAndDestination,
		},
		cache: {
			entriesTotal: cacheTotalEntries,
			clipEntries,
			avatarEntries,
			gameEntries,
			unavailableClips,
			clipSyncStates,
			clipSyncComplete: clipSyncCompleteCount,
			backfillCompleteRatio,
			staleValidatedClips,
			globalReadHitRate: cacheReads.hitRate,
			globalReadTotal: cacheReads.totalReads,
			globalReadHits: cacheReads.hits,
			globalReadMisses: cacheReads.misses,
			globalStaleHits: cacheReads.staleHits,
			cacheReadMetricsStartedAt: cacheReads.startedAt,
			lastCacheReadAt: cacheReads.lastReadAt,
		},
		scheduler: {
			clipCache: scheduler,
		},
		db: {
			ok: dbPingMs < 5000,
			pingMs: dbPingMs,
			healthAggregationMs,
		},
	};

	if (options?.exclude) {
		for (const key of options.exclude) {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			delete (health as any)[key];
		}
	}

	return health as Omit<InstanceHealthSnapshot, TExclude>;
}

export async function getInstanceHealthSnapshot<TExclude extends keyof InstanceHealthSnapshot = never>(options?: { exclude?: TExclude[] }): Promise<Omit<InstanceHealthSnapshot, TExclude>> {
	return database.transaction((transaction) => buildInstanceHealthSnapshot(transaction, options));
}
