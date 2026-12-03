import "server-only";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, type QueryClient } from "@/db/client";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "@/db/auth-schema";
import { resolveCreatorMemberPermissions } from "@/auth/authorize-operation";
import { ConnectedAppError } from "./grants";

/** The sign-in client provisioned together with a connected application, if any. */
async function linkedIdentityClient(clientId: string, client: QueryClient) {
	const [row] = await client.select({ metadata: oauthClient.metadata }).from(oauthClient).where(eq(oauthClient.clientId, clientId)).limit(1);
	const linked = (row?.metadata as { connectedAppIdentityClientId?: unknown } | null)?.connectedAppIdentityClientId;
	return typeof linked === "string" && linked ? linked : null;
}

/** Whether the user signed in to the application through its own sign-in client. */
async function signedInThroughApp(identityClientId: string, subject: string, now: Date, client: QueryClient) {
	const [consent, access, refresh] = await Promise.all([
		client
			.select({ id: oauthConsent.id })
			.from(oauthConsent)
			.where(and(eq(oauthConsent.clientId, identityClientId), eq(oauthConsent.userId, subject)))
			.limit(1),
		client
			.select({ id: oauthAccessToken.id })
			.from(oauthAccessToken)
			.where(and(eq(oauthAccessToken.clientId, identityClientId), eq(oauthAccessToken.userId, subject), isNull(oauthAccessToken.revoked), gt(oauthAccessToken.expiresAt, now)))
			.limit(1),
		client
			.select({ id: oauthRefreshToken.id })
			.from(oauthRefreshToken)
			.where(and(eq(oauthRefreshToken.clientId, identityClientId), eq(oauthRefreshToken.userId, subject), isNull(oauthRefreshToken.revoked), gt(oauthRefreshToken.expiresAt, now)))
			.limit(1),
	]);
	return consent.length > 0 || access.length > 0 || refresh.length > 0;
}

/**
 * Which Clipify permissions a person who signed in to this connected
 * application holds for its granted creator. Applications can only ask about
 * their own signed-in users; everyone else is refused.
 */
export async function readConnectedMemberAccess(clientId: string, creatorId: string, subject: string, options: { now?: Date; client?: QueryClient } = {}) {
	const client = options.client ?? db;
	const now = options.now ?? new Date();
	const identityClientId = await linkedIdentityClient(clientId, client);
	if (!identityClientId || !(await signedInThroughApp(identityClientId, subject, now, client))) throw new ConnectedAppError("SUBJECT_NOT_SIGNED_IN");
	const access = await resolveCreatorMemberPermissions({ creatorId, authUserId: subject, now, client });
	return { creatorId, subject, ...access };
}
