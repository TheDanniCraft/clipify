import "server-only";
import { and, eq, isNull, ne, notLike } from "drizzle-orm";
import { db } from "@/db/client";
import { account as authAccount, member as authMember } from "@/db/auth-schema";
import { creatorAccountsTable, discordMutedPeopleTable as muted } from "@/db/schema";
import { listAuthorizedCreatorOperations, type TrustedCreatorPrincipal } from "@/auth/authorize-operation";
import type { Permission } from "@/auth/permissions";
import { resolveBaseUrl } from "@lib/baseUrl";

const DISCORD_ID = /^\d{5,30}$/;
/** Servers connected on the Automations page are stored as "<server>-<person>", a linked person as their plain ID. */
const isPerson = and(eq(authAccount.providerId, "discord"), notLike(authAccount.accountId, "%-%"))!;

export const connectionsPageUrl = () => new URL("/dashboard/settings?tab=connections", resolveBaseUrl()).toString();

/** Called once Better Auth has stored the Discord account a person signed in with. Clipify only needs its ID. */
export async function recordDiscordPerson(linked: { id: string; userId: string }) {
	await db.transaction(async (tx) => {
		await tx.update(authAccount).set({ accessToken: null, refreshToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null }).where(eq(authAccount.id, linked.id));
		// Someone who switches to another Discord account keeps only the new one.
		await tx.delete(authAccount).where(and(isPerson, eq(authAccount.userId, linked.userId), ne(authAccount.id, linked.id)));
	});
}

export async function isDiscordPersonLinked(authUserId: string) {
	const [linked] = await db
		.select({ id: authAccount.id })
		.from(authAccount)
		.where(and(isPerson, eq(authAccount.userId, authUserId)))
		.limit(1);
	return Boolean(linked);
}

export async function unlinkDiscordPerson(authUserId: string) {
	await db.delete(authAccount).where(and(isPerson, eq(authAccount.userId, authUserId)));
	await db.delete(muted).where(eq(muted.authUserId, authUserId));
}

export type DiscordPrincipal = TrustedCreatorPrincipal & { kind: "session" };

/** Who uses a command, if they linked their Discord account. The old sign-in time keeps actions that need a fresh login on the website. */
export async function discordPrincipal(discordUserId: string | undefined): Promise<DiscordPrincipal | null> {
	if (!discordUserId || !DISCORD_ID.test(discordUserId)) return null;
	const [linked] = await db
		.select({ userId: authAccount.userId })
		.from(authAccount)
		.where(and(isPerson, eq(authAccount.accountId, discordUserId)))
		.limit(1);
	return linked ? { kind: "session", authUserId: linked.userId, authenticatedAt: new Date(0), organizationId: null } : null;
}

export type ManagedCreator = { id: string; username: string; own: boolean };

/** The person's own channel first, then the teams they belong to, limited to those where they hold the permission. */
export async function managedCreators(principal: DiscordPrincipal, permission: Permission): Promise<ManagedCreator[]> {
	const allowed = await listAuthorizedCreatorOperations({ principal, permission });
	return allowed.map(({ creator, accessPath }) => ({ id: creator.id, username: creator.username, own: accessPath === "owner" })).sort((a, b) => Number(b.own) - Number(a.own) || a.username.localeCompare(b.username));
}

export async function wantsApprovalMessages(authUserId: string) {
	return !(await db.select({ id: muted.authUserId }).from(muted).where(eq(muted.authUserId, authUserId)).limit(1)).length;
}

export async function setApprovalMessages(authUserId: string, wanted: boolean) {
	if (wanted) await db.delete(muted).where(eq(muted.authUserId, authUserId));
	else await db.insert(muted).values({ authUserId }).onConflictDoNothing();
}

/** Linked Discord accounts on a creator's own team, without those who turned approval messages off. */
export function teamDiscordAccounts(creatorId: string) {
	return db
		.select({ discordUserId: authAccount.accountId, authUserId: authAccount.userId })
		.from(authAccount)
		.innerJoin(authMember, eq(authMember.userId, authAccount.userId))
		.innerJoin(creatorAccountsTable, eq(creatorAccountsTable.organizationId, authMember.organizationId))
		.leftJoin(muted, eq(muted.authUserId, authAccount.userId))
		.where(and(isPerson, eq(creatorAccountsTable.creatorId, creatorId), isNull(muted.authUserId)));
}
