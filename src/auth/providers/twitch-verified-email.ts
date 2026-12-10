import type { GenericEndpointContext } from "@better-auth/core";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { user as authUsers } from "@/db/auth-schema";

type SignInRejection = { error: "email_not_verified" | "account_not_linked"; errorDescription: string };

const EMAIL_NOT_VERIFIED: SignInRejection = { error: "email_not_verified", errorDescription: "Verify your email on Twitch, then sign in again." };

/** Admits only Twitch sign-ins backed by a verified email, before Better Auth saves a new user or updates the account. */
export async function requireVerifiedTwitchEmail(identity: { id?: unknown; email?: unknown; emailVerified?: unknown }, action: "create-user" | "sign-in", context: GenericEndpointContext): Promise<SignInRejection | undefined> {
	if (action === "create-user") return identity.emailVerified === true ? undefined : EMAIL_NOT_VERIFIED;

	const userId = String(identity.id);
	const [saved] = await db.select({ email: authUsers.email, emailVerified: authUsers.emailVerified }).from(authUsers).where(eq(authUsers.id, userId)).limit(1);
	if (saved?.emailVerified) return;
	if (!saved || identity.emailVerified !== true || typeof identity.email !== "string") return EMAIL_NOT_VERIFIED;

	// Earlier sign-ins could save a user whose email was still unverified. Better Auth only marks it
	// verified after the account hook, which needs the verified email to finish creator setup.
	const email = identity.email.toLowerCase();
	if (email !== saved.email && (await context.context.internalAdapter.findUserByEmail(email))) {
		return { error: "account_not_linked", errorDescription: "This email already belongs to another Clipify account." };
	}
	await context.context.internalAdapter.updateUser(userId, { email, emailVerified: true });
}
