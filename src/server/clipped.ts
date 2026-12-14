import "server-only";
import { and, eq, like, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { userContentStatesTable, usersTable } from "@/db/schema";
import { getAppAccessToken, getUsersDetailsBulk } from "@actions/twitch";
import { readCreatorLibrary } from "@/server/creator-library";
import { buildClippedRecap, CLIPPED_YEAR, FIRST_CLIPPED_YEAR } from "@lib/clipped/recap";
import type { Answers, ClippedRecap, RecapClip } from "@lib/clipped/types";

const timeZoneSchema = z
	.string()
	.max(128)
	.refine((value) => {
		try {
			new Intl.DateTimeFormat("en", { timeZone: value });
			return true;
		} catch {
			return false;
		}
	});

/** Recaps start with 2026. Local development can look further back, because test libraries rarely cover it. */
export const isRecapYear = (year: number) => Number.isInteger(year) && year <= CLIPPED_YEAR && (year >= FIRST_CLIPPED_YEAR || (process.env.NODE_ENV === "development" && year > 2010));

/** Profile pictures for the people the recap shows. They are optional: without them it shows initials. */
async function readAvatars(recap: ClippedRecap, clips: RecapClip[]) {
	const ids = new Map(clips.map((clip) => [clip.clipperName, clip.clipperId]));
	const names = recap.cards.flatMap((card) => (card.id === "roles" ? card.roles.flatMap((role) => [role.names, ...role.options, ...role.ranking.map((entry) => entry.names)].flat()) : card.id === "moment" ? card.takes.map((take) => take.clipperName) : card.id === "core-crew" ? [...card.names, ...card.others] : []));
	const wanted = [...new Set(names.flatMap((name) => ids.get(name) ?? []))];
	if (!wanted.length) return {};
	const pictures = new Map<string, string>();
	try {
		const token = await getAppAccessToken();
		if (!token) return {};
		for (let start = 0; start < wanted.length; start += 100) for (const user of await getUsersDetailsBulk({ userIds: wanted.slice(start, start + 100), accessToken: token.access_token })) pictures.set(user.id, user.profile_image_url);
	} catch {
		return {};
	}
	return Object.fromEntries(names.flatMap((name) => (pictures.has(ids.get(name) ?? "") ? [[name, pictures.get(ids.get(name)!)!]] : [])));
}

/** Reads the stored clip library: a recap never triggers a clip sync. */
export async function readClippedRecap(creator: ClippedRecap["creator"], timeZone: string, year: number) {
	const zone = timeZoneSchema.safeParse(timeZone);
	if (!zone.success) return { ok: false as const, code: "INVALID_INPUT" };
	if (!isRecapYear(year)) return { ok: false as const, code: "INVALID_INPUT" };
	const library = await readCreatorLibrary(creator.id, {}, true);
	if (!library.ok) return { ok: false as const, code: library.code };
	const clips: RecapClip[] = library.clips.flatMap((clip) => (clip.creator_id && clip.creator_name ? [{ id: clip.id, title: clip.title, url: clip.url ?? "", clipperId: clip.creator_id, clipperName: clip.creator_name, createdAt: clip.created_at, views: clip.view_count ?? 0, duration: clip.duration, gameId: clip.game_id || null, vodOffset: clip.vod_offset ?? null, videoId: clip.video_id || null, thumbnailUrl: clip.thumbnail_url ?? null, language: clip.language || null }] : []));
	const games = Object.fromEntries(library.categories.map((category) => [category.id, { name: category.name, artworkUrl: category.artworkUrl?.replace("-40x56.", "-285x380.") ?? null }]));
	const recap = buildClippedRecap({ clips, creator, timeZone: zone.data, year, games });
	return { ok: true as const, complete: library.complete, recap: { ...recap, avatars: await readAvatars(recap, clips) } };
}

// A public recap is one row per creator and year, holding the recap as it was when it became
// public. Private recaps have no row: they are read from the clip library when they are opened.
const KEY = "clipped:";
const savedRecap = (userId: string, year: number) => and(eq(userContentStatesTable.userId, userId), eq(userContentStatesTable.contentKey, `${KEY}${year}`));

/** The creator's public years, newest first. */
export async function readPublicYears(userId: string) {
	const rows = await db
		.select({ key: userContentStatesTable.contentKey })
		.from(userContentStatesTable)
		.where(and(eq(userContentStatesTable.userId, userId), like(userContentStatesTable.contentKey, `${KEY}%`)));
	return rows.map((row) => Number(row.key.slice(KEY.length))).sort((a, b) => b - a);
}

export async function readSavedRecap(userId: string, year: number): Promise<ClippedRecap | null> {
	const [row] = await db.select({ state: userContentStatesTable.state }).from(userContentStatesTable).where(savedRecap(userId, year)).limit(1);
	return row ? (JSON.parse(row.state) as ClippedRecap) : null;
}

export async function publishRecap(userId: string, recap: ClippedRecap) {
	const state = JSON.stringify(recap);
	await db
		.insert(userContentStatesTable)
		.values({ userId, contentKey: `${KEY}${recap.year}`, state })
		.onConflictDoUpdate({ target: [userContentStatesTable.userId, userContentStatesTable.contentKey], set: { state, updatedAt: new Date() } });
}

export async function hideRecap(userId: string, year: number) {
	await db.delete(userContentStatesTable).where(savedRecap(userId, year));
}

// Votes have their own row, because a private recap has none. One set counts for every device.
const votesOf = (userId: string, year: number) => and(eq(userContentStatesTable.userId, userId), eq(userContentStatesTable.contentKey, `clipped-votes:${year}`));

export async function readVotes(userId: string, year: number): Promise<Answers | null> {
	const [row] = await db.select({ state: userContentStatesTable.state }).from(userContentStatesTable).where(votesOf(userId, year)).limit(1);
	return row ? (JSON.parse(row.state) as Answers) : null;
}

/** The first votes count. Another device that locks in later gets those back. */
export async function saveVotes(userId: string, year: number, votes: Answers) {
	await db
		.insert(userContentStatesTable)
		.values({ userId, contentKey: `clipped-votes:${year}`, state: JSON.stringify(votes) })
		.onConflictDoNothing();
	return (await readVotes(userId, year)) ?? votes;
}

/** Who a public address belongs to, with the years that can be opened there. */
export async function readPublicCreator(username: string) {
	const [creator] = await db
		.select({ id: usersTable.id, username: usersTable.username, disabled: usersTable.disabled })
		.from(usersTable)
		.where(sql`lower(${usersTable.username}) = lower(${username})`)
		.limit(1);
	return creator && !creator.disabled ? { id: creator.id, username: creator.username, years: await readPublicYears(creator.id) } : null;
}
