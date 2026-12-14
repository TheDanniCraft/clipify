import { count } from "drizzle-orm";
import type { QueryClient } from "@/db/client";
import { twitchCacheTable } from "@/db/schema";
import { TwitchCacheType } from "@types";
import { staleValidatedClipFilter, unavailableClipFilter } from "./health-counts";

// Three narrow counts replace one scan that decoded every cached clip payload on each sample.
async function queryCacheHealthCounts(db: QueryClient, now: Date) {
	const [totals, unavailable, staleValidated] = await Promise.all([db.select({ type: twitchCacheTable.type, count: count() }).from(twitchCacheTable).groupBy(twitchCacheTable.type).execute(), db.select({ count: count() }).from(twitchCacheTable).where(unavailableClipFilter()).execute(), db.select({ count: count() }).from(twitchCacheTable).where(staleValidatedClipFilter(now)).execute()]);
	return totals.map((row) => {
		const clips = row.type === TwitchCacheType.Clip;
		return { ...row, unavailable: clips ? Number(unavailable[0]?.count ?? 0) : 0, staleValidated: clips ? Number(staleValidated[0]?.count ?? 0) : 0 };
	});
}

// Cache only the expensive cache inventory; liveness and job health remain fresh.
let sample: { expiresAt: number; rows: Awaited<ReturnType<typeof queryCacheHealthCounts>> } | undefined;
let pending: ReturnType<typeof queryCacheHealthCounts> | undefined;
export async function getCacheHealthCounts(db: QueryClient, now: Date) {
	if (sample && sample.expiresAt > Date.now()) return sample.rows;
	if (!pending)
		pending = queryCacheHealthCounts(db, now)
			.then((rows) => {
				sample = { rows, expiresAt: Date.now() + 30000 };
				return rows;
			})
			.finally(() => {
				pending = undefined;
			});
	return pending;
}
