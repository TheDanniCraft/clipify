import "server-only";
import { and, eq, like, sql } from "drizzle-orm";
import type { QueryClient } from "@/db/client";
import { twitchCacheTable } from "@/db/schema";
import { OverlayType, TwitchCacheType } from "@types";

/** Featured only shows clips when the channel has some; otherwise a new overlay starts with All clips. */
export async function defaultOverlayType(client: QueryClient, creatorId: string) {
	const value = sql`${twitchCacheTable.value}::jsonb`;
	const prefix = `clip:${creatorId.replace(/[\%_]/g, "\$&")}:%`;
	const rows = await client
		.select({ found: sql<number>`1` })
		.from(twitchCacheTable)
		.where(and(eq(twitchCacheTable.type, TwitchCacheType.Clip), like(twitchCacheTable.key, prefix), sql`coalesce((coalesce(${value}->'clip', ${value})->>'is_featured')::boolean, false)`, sql`NOT coalesce((${value}->>'unavailable')::boolean, false)`))
		.limit(1);
	return rows.length > 0 ? OverlayType.Featured : OverlayType.All;
}
