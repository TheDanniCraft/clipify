import { and, eq, inArray, isNotNull, notExists, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, type DatabaseClient, type TransactionClient } from "@/db/client";
import { account as authAccount, member as authMember } from "@/db/auth-schema";
import { agencyCreatorLinksTable, autopostConnectionsTable as connections, creatorAccountsTable } from "@/db/schema";
import { autopostAccountProviders, autopostProviderConfiguration } from "@/auth/autopost-providers";

/** Accounts waiting for deletion no longer post or answer. Creators without an account row predate workspaces and stay active. */
export const creatorNotSuspended = (creatorId: AnyPgColumn) =>
	notExists(
		db
			.select({ found: sql`1` })
			.from(creatorAccountsTable)
			.where(and(eq(creatorAccountsTable.creatorId, creatorId), inArray(creatorAccountsTable.status, ["suspended", "purge_eligible"]))),
	);

/** Call before the creator is deleted. A team member may have linked the account, so it does not go with the creator. */
export async function readPostingAccountIds(tx: TransactionClient, creatorId: string) {
	const rows = await tx.select({ id: connections.authAccountId }).from(connections).where(eq(connections.ownerId, creatorId));
	return [...new Set(rows.flatMap(({ id }) => id ?? []))];
}

/** Deletes linked posting accounts, and with them their tokens, once no connection uses them. */
export async function deleteUnusedPostingAccounts(tx: TransactionClient, ids: string[]) {
	if (!ids.length) return [];
	return tx
		.delete(authAccount)
		.where(and(inArray(authAccount.id, ids), inArray(authAccount.providerId, [...autopostAccountProviders]), notExists(tx.select({ id: connections.id }).from(connections).where(eq(connections.authAccountId, authAccount.id)))))
		.returning({ providerId: authAccount.providerId, accessToken: authAccount.accessToken });
}

/** Tells TikTok that Clipify no longer uses these accounts. The tokens are already deleted here, so a failure changes nothing. */
export async function revokePostingAccounts(accounts: { providerId: string; accessToken: string | null }[]) {
	const config = autopostProviderConfiguration("tiktok");
	const tokens = accounts.flatMap(({ providerId, accessToken }) => (providerId === "tiktok" && accessToken ? [accessToken] : []));
	if (!config || !tokens.length) return;
	try {
		const [{ auth }, { decryptOAuthToken }] = await Promise.all([import("@/auth/config"), import("better-auth/oauth2")]);
		const context = await auth.$context;
		for (const stored of tokens) {
			const token = await decryptOAuthToken(stored, context as unknown as Parameters<typeof decryptOAuthToken>[1]);
			const response = await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", { method: "POST", signal: AbortSignal.timeout(10_000), redirect: "error", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: config.clientId, client_secret: config.clientSecret, token: token ?? "" }) });
			await response.body?.cancel();
		}
	} catch {
		// The person can also remove Clipify in TikTok's own settings.
	}
}

/** Someone removed Clipify on Instagram: deletes the account, its tokens and, with the connection, its destinations and posts. */
export async function removeInstagramPerson(userId: string, client: DatabaseClient = db) {
	await client.transaction(async (tx) => {
		const linked = await tx
			.select({ id: authAccount.id })
			.from(authAccount)
			.where(
				and(
					eq(authAccount.providerId, "instagram"),
					or(
						eq(authAccount.accountId, userId),
						inArray(
							authAccount.id,
							tx
								.select({ id: sql<string>`${connections.authAccountId}` })
								.from(connections)
								.where(and(eq(connections.provider, "instagram"), eq(connections.externalId, userId), isNotNull(connections.authAccountId))),
						),
					),
				),
			);
		const ids = linked.map(({ id }) => id);
		await tx.delete(connections).where(and(eq(connections.provider, "instagram"), or(eq(connections.externalId, userId), inArray(connections.authAccountId, ids))));
		await tx.delete(authAccount).where(inArray(authAccount.id, ids));
	});
}

/** Someone who left the team must not keep posting from their own account; the team connects it again. */
export async function isOnCreatorTeam(creatorId: string, authUserId: string) {
	const [workspace] = await db.select({ organizationId: creatorAccountsTable.organizationId }).from(creatorAccountsTable).where(eq(creatorAccountsTable.creatorId, creatorId)).limit(1);
	if (!workspace) return true;
	const agencies = db
		.select({ id: agencyCreatorLinksTable.agencyOrganizationId })
		.from(agencyCreatorLinksTable)
		.where(and(eq(agencyCreatorLinksTable.creatorOrganizationId, workspace.organizationId), eq(agencyCreatorLinksTable.status, "accepted")));
	const [membership] = await db
		.select({ id: authMember.id })
		.from(authMember)
		.where(and(eq(authMember.userId, authUserId), or(eq(authMember.organizationId, workspace.organizationId), inArray(authMember.organizationId, agencies))))
		.limit(1);
	return Boolean(membership) || (await (await import("@/auth/authorize-operation")).isActiveClipifyAdmin(authUserId, db));
}
