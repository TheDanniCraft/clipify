import "server-only";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, type DatabaseClient } from "@/db/client";
import { discordFollowsTable as follows, settingsTable, usersTable } from "@/db/schema";
import type { EndedStream, LiveStream } from "@/server/clip-crawler/live-signals";
import { captureUnexpectedError } from "@lib/sentryServer";
import { sendDiscordCard } from "./discord";
import { byViews, clipListCard, liveCard } from "./discord-cards";
import { activeCreator, creatorFields, followable, type DiscordCreator } from "./discord-creators";
import { AUTOPOST_SETTLE_MS, readStreamClips } from "./runs";

export const MAX_FOLLOWS = 10;
const CLIPS_PER_STREAM = 3;
const RETRY_MS = 5 * 60_000;
/** Old news stays unsaid: after an outage nobody wants yesterday's stream announced. */
const LIVE_EXPIRES_MS = 30 * 60_000;
const CLIPS_EXPIRE_MS = 24 * 3600_000;
/** A stream that starts again this soon was only interrupted. */
const LIVE_REPEAT_MS = 2 * 3600_000;
/** Enough refusals in a row mean the bot was removed or locked out for good. */
const MAX_REFUSALS = 10;

export type FollowOptions = { channelId: string; postClips: boolean; postLive: boolean };

/** Following again changes the channel and what gets posted. */
export async function followCreator(guildId: string, creatorId: string, options: FollowOptions): Promise<"followed" | "changed" | "limit"> {
	return db.transaction(async (tx) => {
		await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`discord-follow:${guildId}`}))`);
		const values = { ...options, refusals: 0, updatedAt: new Date(), ...(options.postClips ? {} : { clipsDueAt: null }), ...(options.postLive ? {} : { liveDueAt: null }) };
		const changed = await tx
			.update(follows)
			.set(values)
			.where(and(eq(follows.guildId, guildId), eq(follows.creatorId, creatorId)))
			.returning({ id: follows.id });
		if (changed.length) return "changed";
		const [{ total }] = await tx.select({ total: count() }).from(follows).where(eq(follows.guildId, guildId));
		if (total >= MAX_FOLLOWS) return "limit";
		await tx.insert(follows).values({ guildId, creatorId, ...options });
		return "followed";
	});
}

/** Lists hidden creators too, so a server can always see and remove what it follows. */
export async function listFollows(guildId: string) {
	return db.select({ creatorId: follows.creatorId, username: usersTable.username, channelId: follows.channelId, postClips: follows.postClips, postLive: follows.postLive }).from(follows).innerJoin(usersTable, eq(usersTable.id, follows.creatorId)).where(eq(follows.guildId, guildId)).orderBy(asc(usersTable.username));
}

export async function unfollowCreator(guildId: string, name: string) {
	const followed = (await listFollows(guildId)).find(({ username }) => username.toLowerCase() === name.toLowerCase());
	if (!followed) return null;
	await db.delete(follows).where(and(eq(follows.guildId, guildId), eq(follows.creatorId, followed.creatorId)));
	return followed.username;
}

/** Called with the shared live poll, in the same transaction as its state. */
export async function queueDiscordFollows(input: { ended: EndedStream[]; started: (LiveStream & { creatorId: string })[] }, now = Date.now(), executor: Pick<DatabaseClient, "update"> = db) {
	for (const stream of input.ended) {
		const startedAt = new Date(stream.startedAt ?? Number.NaN);
		const endedAt = new Date(stream.endedAt);
		if (!(startedAt < endedAt)) continue;
		await executor
			.update(follows)
			// An interrupted stream whose clips still wait keeps its first start.
			.set({ streamStartedAt: sql`CASE WHEN ${follows.clipsDueAt} IS NOT NULL THEN least(${follows.streamStartedAt}, ${startedAt.toISOString()}::timestamptz) ELSE ${startedAt.toISOString()}::timestamptz END`, streamEndedAt: endedAt, clipsDueAt: sql`CASE WHEN ${follows.postClips} THEN ${new Date(now + AUTOPOST_SETTLE_MS).toISOString()}::timestamptz END` })
			.where(eq(follows.creatorId, stream.creatorId));
	}
	// Without a stored state every live creator looks new, so only a recent start counts.
	const fresh = input.started.filter(({ startedAt }) => startedAt && now - Date.parse(startedAt) < LIVE_EXPIRES_MS);
	for (const stream of fresh) {
		const startedAt = new Date(stream.startedAt!);
		await executor
			.update(follows)
			.set({ liveStartedAt: startedAt, liveDueAt: new Date(now) })
			.where(and(eq(follows.creatorId, stream.creatorId), eq(follows.postLive, true), or(isNull(follows.liveStartedAt), lt(follows.liveStartedAt, new Date(startedAt.getTime() - LIVE_REPEAT_MS))), or(isNull(follows.streamEndedAt), lt(follows.streamEndedAt, new Date(now - LIVE_REPEAT_MS)))));
	}
}

type Follow = typeof follows.$inferSelect;
type Kind = "clips" | "live";

/** Null when there is nothing worth a message. */
async function buildCard(kind: Kind, follow: Follow, creator: DiscordCreator, now: number) {
	if (kind === "live") return follow.liveStartedAt && now - follow.liveStartedAt.getTime() < LIVE_EXPIRES_MS + RETRY_MS ? liveCard(creator) : null;
	if (!follow.streamStartedAt || !follow.streamEndedAt || now - follow.streamEndedAt.getTime() > CLIPS_EXPIRE_MS) return null;
	const clips = (await readStreamClips(creator.id, follow.streamStartedAt, follow.streamEndedAt)).sort(byViews).slice(0, CLIPS_PER_STREAM);
	return clips.length ? clipListCard({ creator, clips, heading: `Best clips from ${creator.username.replaceAll("_", String.raw`\_`)}'s stream` }) : null;
}

async function deliver(kind: Kind, now: number) {
	const due = kind === "clips" ? follows.clipsDueAt : follows.liveDueAt;
	const setDue = (value: Date | null) => (kind === "clips" ? { clipsDueAt: value } : { liveDueAt: value });
	const rows = await db
		.select({ follow: follows, creator: creatorFields })
		.from(follows)
		.innerJoin(usersTable, eq(usersTable.id, follows.creatorId))
		.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.where(and(isNotNull(due), lte(due, new Date(now)), activeCreator, followable(sql`${follows.guildId}`)))
		.orderBy(asc(due))
		.limit(50);
	let sent = 0;
	for (const { follow, creator } of rows) {
		const before = (kind === "clips" ? follow.clipsDueAt : follow.liveDueAt)!;
		const retryAt = new Date(now + RETRY_MS);
		// Moving the time claims the post; another server then finds nothing due.
		const claimed = await db
			.update(follows)
			.set(setDue(retryAt))
			.where(and(eq(follows.id, follow.id), eq(due, before)))
			.returning({ id: follows.id });
		if (!claimed.length) continue;
		// A stream that ended meanwhile has set a new time, which stays.
		const mine = and(eq(follows.id, follow.id), eq(due, retryAt));
		try {
			const card = await buildCard(kind, follow, creator, now);
			if (card) {
				const stream = (kind === "clips" ? follow.streamStartedAt : follow.liveStartedAt)!.getTime();
				await sendDiscordCard(follow.channelId, card, `${kind[0]}${follow.id.replaceAll("-", "").slice(0, 14)}${stream.toString(36)}`);
				sent++;
			}
			await db.update(follows).set(setDue(null)).where(mine);
			if (card && follow.refusals) await db.update(follows).set({ refusals: 0 }).where(eq(follows.id, follow.id));
		} catch (error) {
			const code = error && typeof error === "object" && "code" in error ? error.code : null;
			if (code === "discord_channel_gone") await db.delete(follows).where(eq(follows.id, follow.id));
			else if (code === "discord_channel_unavailable") {
				await db.update(follows).set(setDue(null)).where(mine);
				await db
					.update(follows)
					.set({ refusals: sql`${follows.refusals} + 1` })
					.where(eq(follows.id, follow.id));
				await db.delete(follows).where(and(eq(follows.id, follow.id), gt(follows.refusals, MAX_REFUSALS - 1)));
			} else if (code !== "discord_unavailable") {
				await db.update(follows).set(setDue(null)).where(mine);
				captureUnexpectedError(error, "discord-bot", "post-followed-streamer");
			}
			// Otherwise Discord is down for a moment and the claimed time brings the post back.
		}
	}
	return sent;
}

/** Posts what followed streamers did. Hidden creators drop out of the query, and their old posts expire. */
export async function deliverDiscordFollows(now = Date.now()) {
	return (await deliver("live", now)) + (await deliver("clips", now));
}

export async function followedCreators(guildId: string) {
	const ids = (await listFollows(guildId)).map(({ creatorId }) => creatorId);
	if (!ids.length) return [];
	return db
		.select(creatorFields)
		.from(usersTable)
		.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.where(and(inArray(usersTable.id, ids), activeCreator, followable(sql`${guildId}`)));
}
