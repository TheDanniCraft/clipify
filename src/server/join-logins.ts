import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db/client";
import { account, invitation, member, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, passkey, session, user } from "@/db/auth-schema";
import { accountDeletionRequestsTable, agencyAccountsTable, agencyCreatorLinksTable, auditEventsTable, connectedAppGrantsTable, creatorAccountsTable, creatorIdentityLinksTable, discordMutedPeopleTable, mcpConnectionGrantsTable, mcpMutationRetriesTable, runnerProviderStatesTable, usersTable } from "@/db/schema";
import { hasConfirmedSignInEmail } from "@/auth/confirmed-email";

export type JoinOutcome = "joined" | "already-joined" | "twitch-login-has-email" | "email-login-unconfirmed" | "email-login-has-creator";
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Every membership moves. If both logins are in a workspace, the email login's role stays unless the other one owns it. */
async function moveMemberships(tx: Transaction, from: string, to: string) {
	const rows = await tx
		.select()
		.from(member)
		.where(inArray(member.userId, [from, to]))
		.for("update");
	for (const moving of rows.filter((row) => row.userId === from)) {
		const kept = rows.find((row) => row.userId === to && row.organizationId === moving.organizationId);
		if (kept && !moving.role.split(",").includes("owner")) {
			await tx.delete(member).where(eq(member.id, moving.id));
			continue;
		}
		if (kept) await tx.delete(member).where(eq(member.id, kept.id));
		await tx.update(member).set({ userId: to }).where(eq(member.id, moving.id));
	}
}

/** References that only name who did something, or that belong to the person rather than to one sign-in. */
async function moveReferences(tx: Transaction, from: string, to: string) {
	await tx.update(invitation).set({ inviterId: to }).where(eq(invitation.inviterId, from));
	await tx.update(oauthClient).set({ userId: to }).where(eq(oauthClient.userId, from));
	await tx.update(oauthRefreshToken).set({ userId: to }).where(eq(oauthRefreshToken.userId, from));
	await tx.update(oauthAccessToken).set({ userId: to }).where(eq(oauthAccessToken.userId, from));
	await tx.update(oauthConsent).set({ userId: to }).where(eq(oauthConsent.userId, from));
	await tx.update(mcpConnectionGrantsTable).set({ authUserId: to }).where(eq(mcpConnectionGrantsTable.authUserId, from));
	await tx.update(mcpMutationRetriesTable).set({ authUserId: to }).where(eq(mcpMutationRetriesTable.authUserId, from));
	await tx.update(connectedAppGrantsTable).set({ provisionedBy: to }).where(eq(connectedAppGrantsTable.provisionedBy, from));
	await tx.update(runnerProviderStatesTable).set({ authUserId: to }).where(eq(runnerProviderStatesTable.authUserId, from));
	await tx.update(agencyAccountsTable).set({ provisionedBy: to }).where(eq(agencyAccountsTable.provisionedBy, from));
	await tx.update(agencyCreatorLinksTable).set({ proposedBy: to }).where(eq(agencyCreatorLinksTable.proposedBy, from));
	await tx.update(agencyCreatorLinksTable).set({ acceptedBy: to }).where(eq(agencyCreatorLinksTable.acceptedBy, from));
	await tx.update(agencyCreatorLinksTable).set({ revokedBy: to }).where(eq(agencyCreatorLinksTable.revokedBy, from));
	await tx.update(accountDeletionRequestsTable).set({ requestedBy: to }).where(eq(accountDeletionRequestsTable.requestedBy, from));
	await tx.update(accountDeletionRequestsTable).set({ recoveredBy: to }).where(eq(accountDeletionRequestsTable.recoveredBy, from));
	await tx.update(auditEventsTable).set({ actorUserId: to }).where(eq(auditEventsTable.actorUserId, from));
	// Both logins may have turned the messages off, so the row is copied; the old one ends with its login.
	const muted = await tx.select().from(discordMutedPeopleTable).where(eq(discordMutedPeopleTable.authUserId, from));
	if (muted.length) await tx.insert(discordMutedPeopleTable).values({ authUserId: to, createdAt: muted[0].createdAt }).onConflictDoNothing();
}

/**
 * Moves a Twitch login that never proved an email into the email login of the same person, and ends it.
 * The caller has checked a recent email sign-in and a fresh Twitch sign-in for this exact account.
 * Billing, overlays, clips and Runners belong to the creator ID, so they stay where they are.
 */
export async function joinTwitchLogin({ twitchId, twitchUserId, emailUserId }: { twitchId: string; twitchUserId: string; emailUserId: string }): Promise<JoinOutcome> {
	return db.transaction(async (tx) => {
		const logins = await tx
			.select()
			.from(user)
			.where(inArray(user.id, [twitchUserId, emailUserId]))
			.orderBy(user.id)
			.for("update");
		const emailLogin = logins.find((login) => login.id === emailUserId);
		const twitchLogin = logins.find((login) => login.id === twitchUserId);
		if (!hasConfirmedSignInEmail(emailLogin)) return "email-login-unconfirmed";
		const [held] = await tx
			.select({ userId: account.userId })
			.from(account)
			.where(and(eq(account.providerId, "twitch"), eq(account.accountId, twitchId)));
		if (held?.userId === emailUserId) return "already-joined";
		if (!twitchLogin || held?.userId !== twitchUserId || hasConfirmedSignInEmail(twitchLogin)) return "twitch-login-has-email";

		const links = await tx
			.select()
			.from(creatorIdentityLinksTable)
			.where(or(inArray(creatorIdentityLinksTable.authUserId, [twitchUserId, emailUserId]), eq(creatorIdentityLinksTable.creatorId, twitchId)));
		const ownTwitch = await tx
			.select({ id: account.id })
			.from(account)
			.where(and(eq(account.providerId, "twitch"), eq(account.userId, emailUserId)))
			.limit(1);
		if (ownTwitch.length || links.some((link) => link.authUserId === emailUserId)) return "email-login-has-creator";
		// The Twitch account is someone's Runner channel, not the one their creator belongs to.
		if (links.some((link) => link.creatorId !== twitchId || link.authUserId !== twitchUserId)) return "twitch-login-has-email";

		await moveMemberships(tx, twitchUserId, emailUserId);
		await moveReferences(tx, twitchUserId, emailUserId);
		await tx.delete(session).where(eq(session.userId, twitchUserId));
		await tx.delete(passkey).where(eq(passkey.userId, twitchUserId));
		if (links.length) {
			await tx.update(account).set({ userId: emailUserId }).where(eq(account.userId, twitchUserId));
			await tx.update(creatorIdentityLinksTable).set({ authUserId: emailUserId, updatedAt: new Date() }).where(eq(creatorIdentityLinksTable.creatorId, twitchId));
			await tx.update(user).set({ name: twitchLogin.name, image: twitchLogin.image }).where(eq(user.id, emailUserId));
			await tx.update(usersTable).set({ email: emailLogin!.email.toLowerCase(), emailUnconfirmed: false, updatedAt: new Date() }).where(eq(usersTable.id, twitchId));
		}
		// Without a creator the setup never finished. Its Twitch account goes with the login, and connecting sets everything up.
		const [creator] = await tx.select({ organizationId: creatorAccountsTable.organizationId }).from(creatorAccountsTable).where(eq(creatorAccountsTable.creatorId, twitchId));
		await tx.insert(auditEventsTable).values({ actorUserId: emailUserId, accountOrganizationId: creator?.organizationId ?? null, targetType: "creator", targetId: twitchId, action: "account.logins.join", outcome: "success", correlationId: `login-join:${randomUUID()}`, metadata: { endedLogin: twitchUserId } });
		await tx.delete(user).where(eq(user.id, twitchUserId));
		return "joined";
	});
}
