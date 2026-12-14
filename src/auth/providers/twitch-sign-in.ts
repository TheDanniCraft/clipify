import type { AuthContext } from "@better-auth/core";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db/client";
import { account as authAccounts, invitation, user as authUsers } from "@/db/auth-schema";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { findEmailOwner, hasConfirmedSignInEmail } from "../confirmed-email";
import { placeholderEmail } from "../placeholder-email";

export type Rejection = { error: string; errorDescription: string };
export type SignInStore = Pick<AuthContext, "internalAdapter">;
/** The account as Twitch reported it. The user Better Auth builds from it only ever carries a placeholder address. */
export type TwitchAccount = { id: string; email: string; verified: boolean };
/** What a sign-in saves: the address that signs this login in, and the address its emails go to. */
export type TwitchSignIn = { signInEmail: string; confirmed: boolean; contactEmail: string; contactConfirmed: boolean };

const EMAIL_MISSING: Rejection = { error: "email_not_found", errorDescription: "Add an email address on Twitch, then sign in again." };
const EMAIL_IN_USE: Rejection = { error: "account_not_linked", errorDescription: "This email belongs to a Clipify login that signs in by email." };

export function readTwitchAccount(profile: Record<string, unknown> | undefined): TwitchAccount | null {
	const id = typeof profile?.sub === "string" ? profile.sub : "";
	const email = typeof profile?.email === "string" ? profile.email.trim().toLowerCase() : "";
	return id && email ? { id, email, verified: profile?.email_verified === true } : null;
}

/** Frees an address that an earlier release saved without proof, so its owner can use it. */
export async function releaseUnconfirmedEmail({ internalAdapter }: SignInStore, authUserId: string) {
	const [twitch] = await db
		.select({ id: authAccounts.accountId })
		.from(authAccounts)
		.where(and(eq(authAccounts.userId, authUserId), eq(authAccounts.providerId, "twitch")))
		.limit(1);
	await internalAdapter.updateUser(authUserId, { email: placeholderEmail(twitch?.id ?? authUserId), emailVerified: false });
}

async function findLogin(authUserId: string) {
	const [login] = await db.select({ email: authUsers.email, emailVerified: authUsers.emailVerified, creatorId: creatorIdentityLinksTable.creatorId, contactUnconfirmed: usersTable.emailUnconfirmed }).from(authUsers).leftJoin(creatorIdentityLinksTable, eq(creatorIdentityLinksTable.authUserId, authUsers.id)).leftJoin(usersTable, eq(usersTable.id, creatorIdentityLinksTable.creatorId)).where(eq(authUsers.id, authUserId)).limit(1);
	return login ?? null;
}

async function checkInvitedEmail(invitationId: string, twitch: TwitchAccount, provenEmail: string | null): Promise<Rejection | undefined> {
	const [invited] = await db
		.select({ email: invitation.email })
		.from(invitation)
		.where(and(eq(invitation.id, invitationId), eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date())))
		.limit(1);
	const email = invited?.email.toLowerCase();
	if (!email || email === provenEmail) return;
	if (email !== twitch.email) return { error: "invitation_email_mismatch", errorDescription: "This invitation was sent to another email address." };
	// A matching address that Twitch has not verified proves nothing about who was invited.
	return twitch.verified ? EMAIL_IN_USE : { error: "email_not_verified", errorDescription: "Use an email code to accept this invitation." };
}

/**
 * Decides whether a Twitch account may sign in and which address its login gets.
 * Twitch accounts are recognized by their ID only; an address never leads into another login.
 * Runs on the deployment that keeps the login, before Better Auth saves anything.
 */
export async function admitTwitchSignIn(store: SignInStore, twitch: TwitchAccount | null, authUserId: string | null, invitationId?: string): Promise<Rejection | TwitchSignIn | undefined> {
	if (!twitch) return EMAIL_MISSING;
	const login = authUserId ? await findLogin(authUserId) : null;
	if (login && hasConfirmedSignInEmail(login)) return invitationId ? checkInvitedEmail(invitationId, twitch, login.email.toLowerCase()) : undefined;

	const owner = await findEmailOwner(twitch.email, authUserId);
	// Connect Twitch always helps here, because a login without a creator can still take one.
	const ownerUsesEmail = owner?.confirmed && !owner.creatorId;
	const mayStay = login?.creatorId && (twitch.verified || login.contactUnconfirmed === false);
	if (ownerUsesEmail && !mayStay) return EMAIL_IN_USE;

	const confirmed = twitch.verified && !owner?.confirmed;
	if (invitationId) {
		const refused = await checkInvitedEmail(invitationId, twitch, confirmed ? twitch.email : null);
		if (refused) return refused;
	}
	if (owner && confirmed) await releaseUnconfirmedEmail(store, owner.id);
	const signIn: TwitchSignIn = { signInEmail: confirmed ? twitch.email : placeholderEmail(twitch.id), confirmed, contactEmail: twitch.email, contactConfirmed: twitch.verified };
	if (login && authUserId && (login.email !== signIn.signInEmail || login.emailVerified !== confirmed)) await store.internalAdapter.updateUser(authUserId, { email: signIn.signInEmail, emailVerified: confirmed });
	return signIn;
}
