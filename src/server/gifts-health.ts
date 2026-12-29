import { and, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { QueryClient } from "@/db/client";
import { giftLinksTable, giftOpeningsTable } from "@/db/schema";

const kinds = ["free", "bought", "admin"] as const;
type GiftKind = (typeof kinds)[number];

export type GiftHealth = {
	links: { total: number; active: number; unopened: number };
	opened: { total: number; last24h: number; saved: number; withCard: number };
	byKind: Record<GiftKind, { links: number; opened: number }>;
};

/** Gifts without a finished payment don't count, because nobody can open them. */
export async function getGiftHealth(db: QueryClient, now: Date): Promise<GiftHealth> {
	const at = now.toISOString();
	const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
	const canOpen = and(isNull(giftLinksTable.revokedAt), sql`(${giftLinksTable.expiresAt} is null or ${giftLinksTable.expiresAt} > ${at}::timestamptz)`, sql`(${giftLinksTable.maxUses} = 0 or ${giftLinksTable.uses} < ${giftLinksTable.maxUses})`);
	const [links, openings] = await Promise.all([
		db
			.select({ kind: giftLinksTable.kind, total: count(), active: sql<number>`count(*) filter (where ${canOpen})`, unopened: sql<number>`count(*) filter (where ${canOpen} and ${giftLinksTable.uses} = 0)` })
			.from(giftLinksTable)
			.where(isNotNull(giftLinksTable.paidAt))
			.groupBy(giftLinksTable.kind),
		db
			.select({
				kind: giftLinksTable.kind,
				total: count(),
				last24h: sql<number>`count(*) filter (where ${giftOpeningsTable.openedAt} >= ${dayAgo}::timestamptz)`,
				saved: sql<number>`count(*) filter (where ${giftOpeningsTable.startedAt} is null)`,
				withCard: sql<number>`count(*) filter (where ${giftLinksTable.requiresCard})`,
			})
			.from(giftOpeningsTable)
			.innerJoin(giftLinksTable, eq(giftLinksTable.id, giftOpeningsTable.giftId))
			.groupBy(giftLinksTable.kind),
	]);
	const sum = <T extends string>(rows: Record<T, unknown>[], key: T) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
	return {
		links: { total: sum(links, "total"), active: sum(links, "active"), unopened: sum(links, "unopened") },
		opened: { total: sum(openings, "total"), last24h: sum(openings, "last24h"), saved: sum(openings, "saved"), withCard: sum(openings, "withCard") },
		byKind: Object.fromEntries(kinds.map((kind) => [kind, { links: Number(links.find((row) => row.kind === kind)?.total ?? 0), opened: Number(openings.find((row) => row.kind === kind)?.total ?? 0) }])) as GiftHealth["byKind"],
	};
}
