import * as Sentry from "@sentry/nextjs";
import type { GenericEndpointContext } from "@better-auth/core";
import { getSessionFromCtx } from "better-auth/api";
import { and, eq, or } from "drizzle-orm";
import { db } from "@/db/client";
import { account as authAccounts } from "@/db/auth-schema";
import { creatorIdentityLinksTable } from "@/db/schema";
import { joinTwitchLogin, type JoinOutcome } from "@/server/join-logins";
import { FRESH_SESSION_MS } from "../credential-policy";
import type { Rejection, TwitchAccount } from "./twitch-sign-in";

const ALREADY_CONNECTED: Rejection = { error: "twitch_already_connected", errorDescription: "This login already has a Twitch account." };
const SIGN_IN_AGAIN: Rejection = { error: "reauthentication_required", errorDescription: "Sign in with an email code again." };
const IN_USE: Rejection = { error: "account_already_linked_to_different_user", errorDescription: "This Twitch account belongs to another Clipify login." };
const REFUSED: Partial<Record<JoinOutcome, Rejection>> = { "twitch-login-has-email": IN_USE, "email-login-unconfirmed": SIGN_IN_AGAIN, "email-login-has-creator": ALREADY_CONNECTED };

/** Joining changes who can open a creator account, so it needs an email sign-in from the last minutes. */
async function signedInRecently(context: GenericEndpointContext, authUserId: string) {
	const current = await getSessionFromCtx(context);
	return current?.user.id === authUserId && Date.now() - new Date(current.session.createdAt).getTime() < FRESH_SESSION_MS;
}

/**
 * Decides whether a signed-in person may connect this Twitch account to their own login.
 * If it already signs in on its own without a proven email, both logins become one.
 */
export async function checkTwitchConnection(context: GenericEndpointContext, twitch: Pick<TwitchAccount, "id">, authUserId: string): Promise<{ rejection?: Rejection; joined?: boolean }> {
	const links = await db
		.select({ authUserId: creatorIdentityLinksTable.authUserId, creatorId: creatorIdentityLinksTable.creatorId })
		.from(creatorIdentityLinksTable)
		.where(or(eq(creatorIdentityLinksTable.creatorId, twitch.id), eq(creatorIdentityLinksTable.authUserId, authUserId)));
	const [held] = await db
		.select({ userId: authAccounts.userId })
		.from(authAccounts)
		.where(and(eq(authAccounts.providerId, "twitch"), eq(authAccounts.accountId, twitch.id)))
		.limit(1);
	const ownsCreator = links.some((link) => link.authUserId === authUserId);
	if (!held || held.userId === authUserId) {
		if (links.some((link) => link.authUserId !== authUserId)) return { rejection: IN_USE };
		return links.some((link) => link.creatorId !== twitch.id) ? { rejection: ALREADY_CONNECTED } : {};
	}
	if (ownsCreator) return { rejection: IN_USE };
	if (!(await signedInRecently(context, authUserId))) return { rejection: SIGN_IN_AGAIN };
	const outcome = await joinTwitchLogin({ twitchId: twitch.id, twitchUserId: held.userId, emailUserId: authUserId });
	return REFUSED[outcome] ? { rejection: REFUSED[outcome] } : { joined: true };
}

/** Creator setup failed, so drop the half-connected account and let the person try again. */
export async function undoTwitchConnection(account: { id: string; userId: string }, error: unknown) {
	Sentry.captureException(error, { tags: { operation: "twitch_connection" } });
	await db.delete(authAccounts).where(and(eq(authAccounts.id, account.id), eq(authAccounts.userId, account.userId)));
}
