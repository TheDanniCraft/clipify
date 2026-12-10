import * as Sentry from "@sentry/nextjs";
import { and, eq, gt, or } from "drizzle-orm";
import { db } from "@/db/client";
import { account as authAccounts, invitation, user as authUsers } from "@/db/auth-schema";
import { creatorIdentityLinksTable } from "@/db/schema";

type TwitchIdentity = { id?: unknown; email?: unknown; emailVerified?: unknown };
type Rejection = { error: string; errorDescription: string };

/** On an invitation, refuses a Twitch account for another address before anyone is signed in or signed up. */
export async function requireInvitedEmail(invitationId: string, identity: TwitchIdentity, action: "create-user" | "sign-in"): Promise<Rejection | undefined> {
	const [invited] = await db
		.select({ email: invitation.email })
		.from(invitation)
		.where(and(eq(invitation.id, invitationId), eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date())))
		.limit(1);
	if (!invited) return;
	// A returning login is known to Clipify by its saved email, which may differ from the one on Twitch.
	const [saved] =
		action === "sign-in"
			? await db
					.select({ email: authUsers.email })
					.from(authUsers)
					.where(eq(authUsers.id, String(identity.id)))
					.limit(1)
			: [identity];
	if (String(saved?.email).toLowerCase() === invited.email.toLowerCase()) return;
	return { error: "invitation_email_mismatch", errorDescription: "This invitation was sent to another email address." };
}

/** Decides whether a signed-in person may connect this Twitch account to their own login. */
export async function checkTwitchConnection(identity: TwitchIdentity, twitchId: unknown): Promise<Rejection | undefined> {
	if (identity.emailVerified !== true) return { error: "email_not_verified", errorDescription: "Verify your email on Twitch, then try again." };
	const authUserId = String(identity.id);
	const links = await db
		.select({ authUserId: creatorIdentityLinksTable.authUserId, creatorId: creatorIdentityLinksTable.creatorId })
		.from(creatorIdentityLinksTable)
		.where(or(eq(creatorIdentityLinksTable.creatorId, String(twitchId)), eq(creatorIdentityLinksTable.authUserId, authUserId)));
	if (links.some((link) => link.authUserId !== authUserId)) return { error: "account_already_linked_to_different_user", errorDescription: "This Twitch account belongs to another Clipify login." };
	if (links.some((link) => link.creatorId !== String(twitchId))) return { error: "twitch_already_connected", errorDescription: "This login already has a Twitch account." };
}

/** Creator setup failed, so drop the half-connected account and let the person try again. */
export async function undoTwitchConnection(account: { id: string; userId: string }, error: unknown) {
	Sentry.captureException(error, { tags: { operation: "twitch_connection" } });
	await db.delete(authAccounts).where(and(eq(authAccounts.id, account.id), eq(authAccounts.userId, account.userId)));
}
