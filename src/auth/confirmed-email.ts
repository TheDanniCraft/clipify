import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db, type QueryClient } from "@/db/client";
import { user as authUsers } from "@/db/auth-schema";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { isPlaceholderEmail } from "./placeholder-email";

export function hasConfirmedSignInEmail(login: { email: string; emailVerified: boolean } | null | undefined) {
	return Boolean(login?.emailVerified && login.email.trim() && !isPlaceholderEmail(login.email));
}

/** The address of a login and whether its owner has proven it. Only `signIn` addresses accept email codes. */
export async function getAccountEmail(authUserId: string, client: Pick<QueryClient, "select"> = db): Promise<{ email: string | null; confirmed: boolean; signIn: boolean }> {
	const [login] = await client.select({ email: authUsers.email, emailVerified: authUsers.emailVerified }).from(authUsers).where(eq(authUsers.id, authUserId)).limit(1);
	if (login && hasConfirmedSignInEmail(login)) return { email: login.email, confirmed: true, signIn: true };
	const [creator] = await client.select({ email: usersTable.email, unconfirmed: usersTable.emailUnconfirmed }).from(creatorIdentityLinksTable).innerJoin(usersTable, eq(usersTable.id, creatorIdentityLinksTable.creatorId)).where(eq(creatorIdentityLinksTable.authUserId, authUserId)).limit(1);
	if (!creator?.email || isPlaceholderEmail(creator.email)) return { email: null, confirmed: false, signIn: false };
	return { email: creator.email, confirmed: !creator.unconfirmed, signIn: false };
}

export async function getConfirmedEmail(authUserId: string, client?: Pick<QueryClient, "select">) {
	const { email, confirmed } = await getAccountEmail(authUserId, client);
	return confirmed ? email : null;
}

/** Another login that has this address as its sign-in email, with or without proof. */
export async function findEmailOwner(email: string, exceptAuthUserId: string | null, client: Pick<QueryClient, "select"> = db) {
	const [owner] = await client
		.select({ id: authUsers.id, confirmed: authUsers.emailVerified, creatorId: creatorIdentityLinksTable.creatorId })
		.from(authUsers)
		.leftJoin(creatorIdentityLinksTable, eq(creatorIdentityLinksTable.authUserId, authUsers.id))
		.where(and(eq(authUsers.email, email.toLowerCase()), ne(authUsers.id, exceptAuthUserId ?? "")))
		.limit(1);
	return owner ?? null;
}
