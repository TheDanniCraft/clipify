import { and, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import type { QueryClient } from "@/db/client";
import { autopostAutomationsTable, autopostDestinationsTable, autopostPostsTable, autopostRunsTable } from "@/db/schema";
import { getRenderWorkerHealth } from "@/server/render-worker/broker";
import { autopostProviders, type AutopostProvider } from "@lib/autopost";

type RenderMetrics = { started: number; succeeded: number; failed: number; active: number; totalSeconds: number; lastSeconds: number; longestSeconds: number };

declare global {
	var __autopostRenderMetrics: RenderMetrics | undefined;
}

/** Counted per server process since it started, like the other runtime counters of the health snapshot. */
const renderMetrics = () => (globalThis.__autopostRenderMetrics ??= { started: 0, succeeded: 0, failed: 0, active: 0, totalSeconds: 0, lastSeconds: 0, longestSeconds: 0 });

export async function measureAutopostRender<T>(render: () => Promise<T>): Promise<T> {
	const metrics = renderMetrics();
	const started = performance.now();
	metrics.started += 1;
	metrics.active += 1;
	try {
		const result = await render();
		const seconds = (performance.now() - started) / 1000;
		metrics.succeeded += 1;
		metrics.totalSeconds += seconds;
		metrics.lastSeconds = seconds;
		metrics.longestSeconds = Math.max(metrics.longestSeconds, seconds);
		return result;
	} catch (error) {
		metrics.failed += 1;
		throw error;
	} finally {
		metrics.active -= 1;
	}
}

const DAY_MS = 24 * 3600_000;

/** Queue, results and render load of the automations. Counts only, never clips or creators. */
export async function getAutopostHealth(db: QueryClient, now = new Date()) {
	const posts = autopostPostsTable;
	const at = sql`${now.toISOString()}::timestamptz`;
	const dayAgo = new Date(now.getTime() - DAY_MS);
	const since = sql`${dayAgo.toISOString()}::timestamptz`;
	const active = sql`(${autopostDestinationsTable.enabled} AND ${autopostAutomationsTable.enabled})`;
	const due = sql`${posts.status} = 'queued' AND ${posts.scheduledAt} <= ${at}`;
	const posted24h = sql`${posts.status} = 'posted' AND ${posts.postedAt} >= ${since}`;
	const failed24h = sql`${posts.status} = 'failed' AND ${posts.updatedAt} >= ${since}`;

	const [automations] = await db.select({ total: sql<number>`count(*)`, enabled: sql<number>`count(*) filter (where ${autopostAutomationsTable.enabled})` }).from(autopostAutomationsTable);
	const places = await db
		.select({ provider: autopostDestinationsTable.provider, active: sql<number>`count(*) filter (where ${active})`, automatic: sql<number>`count(*) filter (where ${active} AND ${autopostDestinationsTable.mode} = 'automatic')` })
		.from(autopostDestinationsTable)
		.innerJoin(autopostAutomationsTable, eq(autopostAutomationsTable.id, autopostDestinationsTable.automationId))
		.groupBy(autopostDestinationsTable.provider);
	const [runs] = await db
		.select({
			waiting: sql<number>`count(*) filter (where ${autopostRunsTable.status} IN ('pending', 'claimed'))`,
			finished24h: sql<number>`count(*) filter (where ${autopostRunsTable.status} = 'done' AND ${autopostRunsTable.updatedAt} >= ${since})`,
			failed24h: sql<number>`count(*) filter (where ${autopostRunsTable.status} = 'failed' AND ${autopostRunsTable.updatedAt} >= ${since})`,
		})
		.from(autopostRunsTable)
		.where(or(inArray(autopostRunsTable.status, ["pending", "claimed"]), gte(autopostRunsTable.updatedAt, dayAgo)));
	const byProvider = await db
		.select({
			provider: autopostDestinationsTable.provider,
			waiting: sql<number>`count(*) filter (where ${due} AND ${active})`,
			scheduled: sql<number>`count(*) filter (where ${posts.status} = 'queued' AND ${posts.scheduledAt} > ${at} AND ${active})`,
			paused: sql<number>`count(*) filter (where ${posts.status} = 'queued' AND NOT ${active})`,
			working: sql<number>`count(*) filter (where ${posts.status} = 'claimed' AND ${posts.claimExpiresAt} > ${at})`,
			stalled: sql<number>`count(*) filter (where ${posts.status} = 'claimed' AND (${posts.claimExpiresAt} IS NULL OR ${posts.claimExpiresAt} <= ${at}))`,
			processing: sql<number>`count(*) filter (where ${posts.status} = 'processing')`,
			awaitingApproval: sql<number>`count(*) filter (where ${posts.status} = 'awaiting_approval')`,
			posted24h: sql<number>`count(*) filter (where ${posted24h})`,
			failed24h: sql<number>`count(*) filter (where ${failed24h})`,
			postedTotal: sql<number>`count(*) filter (where ${posts.status} = 'posted')`,
			quotaPaused: sql<number>`count(*) filter (where ${posts.status} = 'queued' AND ${posts.lastError} = 'youtube_quota' AND ${posts.scheduledAt} > ${at})`,
			// YouTube counts its daily uploads from midnight Pacific Time.
			postedToday: sql<number>`count(*) filter (where ${posts.status} = 'posted' AND ${posts.postedAt} >= date_trunc('day', ${at} AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles')`,
			oldestWaitSeconds: sql<number>`coalesce(greatest(extract(epoch FROM (${at} - min(${posts.scheduledAt}) filter (where ${due} AND ${active}))), 0), 0)`,
			waitSum: sql<number>`coalesce(sum(greatest(extract(epoch FROM (${posts.postedAt} - ${posts.scheduledAt})), 0)) filter (where ${posted24h}), 0)`,
		})
		.from(posts)
		.innerJoin(autopostDestinationsTable, eq(autopostDestinationsTable.id, posts.destinationId))
		.innerJoin(autopostAutomationsTable, eq(autopostAutomationsTable.id, autopostDestinationsTable.automationId))
		.where(ne(posts.status, "dismissed"))
		.groupBy(autopostDestinationsTable.provider);
	const reasons = await db
		.select({ reason: posts.lastError, count: sql<number>`count(*)` })
		.from(posts)
		.where(and(eq(posts.status, "failed"), gte(posts.updatedAt, dayAgo)))
		.groupBy(posts.lastError);

	const rows = byProvider.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === "provider" ? value : Number(value)])) as Omit<typeof row, "provider"> & { provider: string });
	const sum = (key: Exclude<keyof (typeof rows)[number], "provider">) => rows.reduce((total, row) => total + row[key], 0);
	const provider = (id: AutopostProvider) => {
		const row = rows.find((entry) => entry.provider === id);
		const place = places.find((entry) => entry.provider === id);
		return { places: Number(place?.active ?? 0), automaticPlaces: Number(place?.automatic ?? 0), waiting: row?.waiting ?? 0, awaitingApproval: row?.awaitingApproval ?? 0, posted24h: row?.posted24h ?? 0, failed24h: row?.failed24h ?? 0, postedTotal: row?.postedTotal ?? 0 };
	};
	const youtube = rows.find((row) => row.provider === "youtube");
	const metrics = renderMetrics();
	return {
		automations: { total: Number(automations?.total ?? 0), enabled: Number(automations?.enabled ?? 0) },
		streams: { waiting: Number(runs?.waiting ?? 0), finished24h: Number(runs?.finished24h ?? 0), failed24h: Number(runs?.failed24h ?? 0) },
		queue: {
			waiting: sum("waiting"),
			scheduled: sum("scheduled"),
			paused: sum("paused"),
			working: sum("working"),
			stalled: sum("stalled"),
			processing: sum("processing"),
			awaitingApproval: sum("awaitingApproval"),
			oldestWaitSeconds: Math.max(0, ...rows.map((row) => row.oldestWaitSeconds)),
		},
		posts: { posted24h: sum("posted24h"), failed24h: sum("failed24h"), postedTotal: sum("postedTotal"), averageDelaySeconds: sum("posted24h") ? sum("waitSum") / sum("posted24h") : 0 },
		workers: getRenderWorkerHealth(),
		renders: { started: metrics.started, succeeded: metrics.succeeded, failed: metrics.failed, active: metrics.active, averageSeconds: metrics.succeeded ? metrics.totalSeconds / metrics.succeeded : 0, lastSeconds: metrics.lastSeconds, longestSeconds: metrics.longestSeconds },
		youtube: { postedToday: youtube?.postedToday ?? 0, quotaPaused: youtube?.quotaPaused ?? 0 },
		byProvider: Object.fromEntries(autopostProviders.map((id) => [id, provider(id)])) as Record<AutopostProvider, ReturnType<typeof provider>>,
		failureReasons24h: Object.fromEntries(reasons.map((row) => [row.reason ?? "unknown", Number(row.count)])) as Record<string, number>,
	};
}

export type AutopostHealth = Awaited<ReturnType<typeof getAutopostHealth>>;
