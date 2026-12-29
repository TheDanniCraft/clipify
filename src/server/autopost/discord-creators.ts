import "server-only";
import { and, asc, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { autopostAutomationsTable, autopostConnectionsTable, settingsTable, usersTable } from "@/db/schema";
import { creatorNotSuspended } from "./accounts";

export type DiscordCreator = { id: string; username: string; publicPage: boolean };

/** The same creators as in Clipify Discovery and the sitemap. Needs a join with the settings. */
export const publicPage = and(eq(settingsTable.creatorPageEnabled, true), or(eq(settingsTable.creatorPageVisibility, "discoverable"), and(isNull(settingsTable.creatorPageVisibility), eq(settingsTable.showOnCommunityPage, true))))!;
export const creatorFields = { id: usersTable.id, username: usersTable.username, publicPage: sql<boolean>`coalesce(${publicPage}, false)` };
export const activeCreator = and(eq(usersTable.disabled, false), creatorNotSuspended(usersTable.id))!;

/** Creators whose Clipify connection added the bot to this server. */
export async function serverCreators(guildId: string | undefined): Promise<DiscordCreator[]> {
	if (!guildId) return [];
	return db
		.select(creatorFields)
		.from(autopostConnectionsTable)
		.innerJoin(usersTable, eq(usersTable.id, autopostConnectionsTable.ownerId))
		.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.where(and(eq(autopostConnectionsTable.provider, "discord"), eq(autopostConnectionsTable.externalId, guildId), activeCreator));
}

async function firstCreator(match: SQL, visible: SQL): Promise<DiscordCreator | null> {
	const [creator] = await db
		.select(creatorFields)
		.from(usersTable)
		.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.leftJoin(autopostAutomationsTable, eq(autopostAutomationsTable.creatorId, usersTable.id))
		.where(and(match, activeCreator, visible))
		.limit(1);
	return creator ?? null;
}

/** Unlisted and turned off pages stay hidden, unless the creator connected this server or posts clips automatically. */
const mayBeShown = or(publicPage, eq(autopostAutomationsTable.enabled, true))!;

const named = (name: string) => sql`lower(${usersTable.username}) = ${name.toLowerCase()}`;

export async function findCreator(name: string, guildCreators: DiscordCreator[]) {
	return guildCreators.find((creator) => creator.username.toLowerCase() === name.toLowerCase()) ?? firstCreator(named(name), mayBeShown);
}

export async function findCreatorById(id: string, guildCreators: DiscordCreator[]) {
	return guildCreators.find((creator) => creator.id === id) ?? firstCreator(eq(usersTable.id, id), mayBeShown);
}

/** Following needs a public page: posting on their own server is no permission to be posted elsewhere. */
export async function findFollowableCreator(name: string, guildCreators: DiscordCreator[]) {
	return guildCreators.find((creator) => creator.username.toLowerCase() === name.toLowerCase()) ?? firstCreator(named(name), publicPage);
}

/** A creator who hides the page later is no longer posted either. */
export const followable = (guildId: typeof autopostConnectionsTable.externalId | SQL) =>
	or(
		publicPage,
		exists(
			db
				.select({ found: sql`1` })
				.from(autopostConnectionsTable)
				.where(and(eq(autopostConnectionsTable.provider, "discord"), eq(autopostConnectionsTable.ownerId, usersTable.id), sql`${autopostConnectionsTable.externalId} = ${guildId}`)),
		),
	)!;

/** Names for the suggestions while someone types. */
export async function suggestCreators(typed: string) {
	const prefix = typed
		.toLowerCase()
		.replace(/[^a-z0-9_]/g, "")
		.replaceAll("_", String.raw`\_`);
	const rows = await db
		.select({ username: usersTable.username })
		.from(usersTable)
		.innerJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.where(and(sql`lower(${usersTable.username}) LIKE ${`${prefix}%`}`, activeCreator, publicPage))
		.orderBy(asc(usersTable.username))
		.limit(25);
	return rows.map(({ username }) => username);
}
