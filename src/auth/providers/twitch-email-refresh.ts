import { randomUUID } from "node:crypto";
import type { AuthContext, GenericEndpointContext } from "@better-auth/core";
import { isPrimaryTwitchAccount } from "@/server/primary-twitch-account";
import { queueIdentityEmail } from "@/server/notifications/identity-events";
import { EMAIL_OTP_POLICY } from "../credential-policy";
import { hasConfirmedSignInEmail } from "../confirmed-email";
import type { Rejection, TwitchAccount } from "./twitch-sign-in";

type Store = Pick<AuthContext, "internalAdapter">;

const approval = (authUserId: string) => `twitch-email-refresh:${authUserId}`;

/** Remembers that the current address confirmed this change, as every email change requires. */
export async function approveEmailRefresh({ internalAdapter }: Store, user: { id: string; email: string }) {
	await internalAdapter.deleteVerificationByIdentifier(approval(user.id));
	await internalAdapter.createVerificationValue({ identifier: approval(user.id), value: user.email.toLowerCase(), expiresAt: new Date(Date.now() + EMAIL_OTP_POLICY.expiresInSeconds * 1000) });
}

/**
 * Moves a login to the verified email of its own Twitch account, during a fresh Twitch sign-in.
 * A rejection changes nothing. Saving the user also updates the creator profile.
 */
export async function refreshEmailFromTwitch({ context }: GenericEndpointContext, twitch: TwitchAccount | null, twitchId: unknown, login: { userId: string }): Promise<Rejection | undefined> {
	const { internalAdapter } = context;
	if (!(await isPrimaryTwitchAccount({ userId: login.userId, providerId: "twitch", accountId: String(twitchId) }))) return { error: "twitch_account_mismatch", errorDescription: "This is not the Twitch account connected to your login." };
	if (!twitch?.verified) return { error: "email_not_verified", errorDescription: "Verify your email on Twitch, then try again." };

	const { email } = twitch;
	const current = await internalAdapter.findUserById(login.userId);
	if (!hasConfirmedSignInEmail(current)) return { error: "email_refresh_expired", errorDescription: "Confirm your email first." };
	if (current?.email.toLowerCase() === email) return { error: "email_unchanged", errorDescription: "Your Clipify email already matches Twitch." };
	const inUse = { error: "email_in_use", errorDescription: "Another Clipify login uses this email." };
	if (await internalAdapter.findUserByEmail(email)) return inUse;

	const approved = await internalAdapter.consumeVerificationValue(approval(login.userId));
	if (!current || !approved || approved.expiresAt <= new Date() || approved.value !== current.email.toLowerCase()) return { error: "email_refresh_expired", errorDescription: "Confirm your current email again." };
	try {
		await internalAdapter.updateUser(login.userId, { email, emailVerified: true });
	} catch (error) {
		// Someone else can take the address between the check and the update.
		if (await internalAdapter.findUserByEmail(email).then((owner) => owner && owner.user.id !== login.userId)) return inUse;
		throw error;
	}
	const key = randomUUID();
	await queueIdentityEmail(current.email, { type: "security", change: "email-changed" }, `email-change:${key}:old`);
	await queueIdentityEmail(email, { type: "security", change: "email-changed" }, `email-change:${key}:new`);
}
