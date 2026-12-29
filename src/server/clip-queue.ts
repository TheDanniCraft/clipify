import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { modQueueTable, queueTable } from "@/db/schema";

export async function addVerifiedRewardClipToQueue(overlayId: string, clipId: string) {
	await db.insert(queueTable).values({ overlayId, clipId }).execute();
}

export async function addVerifiedChatClipToModQueue(broadcasterId: string, clipId: string) {
	await db.insert(modQueueTable).values({ broadcasterId, clipId }).execute();
}

/** False when the clip already waits, for example because two servers answered the same click during a deployment. */
export async function addVerifiedDiscordClipToModQueue(broadcasterId: string, clipId: string) {
	return db.transaction(async (tx) => {
		await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`discord-play:${broadcasterId}`}))`);
		const added = await tx.execute(sql`INSERT INTO ${modQueueTable} (broadcaster_id, clip_id) SELECT ${broadcasterId}, ${clipId} WHERE NOT EXISTS (SELECT 1 FROM ${modQueueTable} WHERE ${modQueueTable.broadcasterId} = ${broadcasterId} AND ${modQueueTable.clipId} = ${clipId})`);
		return (added.rowCount ?? 0) > 0;
	});
}
