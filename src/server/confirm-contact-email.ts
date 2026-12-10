import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { findEmailOwner } from "@/auth/confirmed-email";
import { releaseUnconfirmedEmail, type SignInStore } from "@/auth/providers/twitch-sign-in";

/**
 * Saves an address the login proved with a code for its creators' emails. If no other login signs in with it, it also becomes this login's sign-in email.
 * It never joins or opens another login: that needs a sign-in with the address and then Connect Twitch.
 */
export async function applyConfirmedEmail(store: SignInStore, authUserId: string, email: string) {
	const owner = await findEmailOwner(email, authUserId);
	if (owner && !owner.confirmed) await releaseUnconfirmedEmail(store, owner.id);
	const signIn = !owner?.confirmed;
	await db
		.update(usersTable)
		.set({ email, emailUnconfirmed: false, updatedAt: new Date() })
		.where(inArray(usersTable.id, db.select({ id: creatorIdentityLinksTable.creatorId }).from(creatorIdentityLinksTable).where(eq(creatorIdentityLinksTable.authUserId, authUserId))));
	if (signIn) await store.internalAdapter.updateUser(authUserId, { email, emailVerified: true });
	return { signIn };
}
