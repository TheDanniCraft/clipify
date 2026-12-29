import "server-only";
import { and, eq } from "drizzle-orm";
import { db, type QueryClient } from "@/db/client";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { Role } from "@/app/lib/types";
import { availableAutopostProviders } from "./autopost-providers";

/** Whether the signed-in person is a Clipify admin, whichever creator they are working on. */
async function isAdmin(authUserId: string, client: QueryClient) {
	const [admin] = await client
		.select({ id: usersTable.id })
		.from(creatorIdentityLinksTable)
		.innerJoin(usersTable, eq(usersTable.id, creatorIdentityLinksTable.creatorId))
		.where(and(eq(creatorIdentityLinksTable.authUserId, authUserId), eq(usersTable.role, Role.Admin), eq(usersTable.disabled, false)))
		.limit(1);
	return Boolean(admin);
}

/** The destinations this person can use. Admins also get those that still wait for the platform's approval. */
export async function autopostProvidersFor(authUserId: string, client: QueryClient = db) {
	const everyone = availableAutopostProviders();
	const admins = availableAutopostProviders(process.env, { admin: true });
	const hidden = Object.entries(admins).some(([provider, open]) => open && !everyone[provider as keyof typeof everyone]);
	return hidden && (await isAdmin(authUserId, client)) ? admins : everyone;
}
