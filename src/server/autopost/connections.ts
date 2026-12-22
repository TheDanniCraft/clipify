import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { setTokenUtil } from "better-auth/oauth2";
import { db, dbPool } from "@/db/client";
import { account as authAccount } from "@/db/auth-schema";
import { autopostConnectionsTable as connections } from "@/db/schema";
import { withSerializedProviderCredential } from "@/server/provider-credentials";
import { AutopostError } from "./render";
import { refreshInstagramToken } from "./provider-accounts";
import { isOnCreatorTeam } from "./accounts";

/** TikTok tokens last a day and may not expire during an upload; Instagram's can only be extended while valid. */
const REFRESH_WINDOW = { tiktok: 5 * 60_000, instagram: 7 * 24 * 3600_000 };

/** Better Auth owns the tokens. The lock keeps two posts from rotating the same refresh token. */
function readAccessToken(provider: "tiktok" | "instagram", accountId: string, userId: string) {
	return withSerializedProviderCredential(dbPool, accountId, async () => {
		const { auth } = await import("@/auth/config");
		const body = { accountId, userId };
		const current = await auth.api.getAccessToken({ body });
		const expiresAt = current.accessTokenExpiresAt ? new Date(current.accessTokenExpiresAt).getTime() : Infinity;
		if (expiresAt > Date.now() + REFRESH_WINDOW[provider]) return current.accessToken;
		try {
			if (provider === "tiktok") {
				const refreshed = await auth.api.refreshToken({ body });
				if (refreshed.accessToken) return refreshed.accessToken;
			} else {
				const refreshed = await refreshInstagramToken(current.accessToken);
				if (refreshed) {
					const context = await auth.$context;
					await context.internalAdapter.updateAccount(accountId, { accessToken: await setTokenUtil(refreshed.accessToken, context as unknown as Parameters<typeof setTokenUtil>[1]), accessTokenExpiresAt: refreshed.accessTokenExpiresAt });
					return refreshed.accessToken;
				}
			}
		} catch {
			// A failed early refresh is harmless while the current token still works.
		}
		if (expiresAt > Date.now()) return current.accessToken;
		throw new AutopostError(`${provider}_reconnect_required`, false);
	});
}

/** Hands a valid access token of a connected account to `run`. */
export async function withAutopostConnection<T>(ownerId: string, connectionId: string, signal: AbortSignal, run: (context: { accessToken: string; externalId: string; name: string }) => Promise<T>): Promise<T> {
	const [row] = await db
		.select({ provider: connections.provider, externalId: connections.externalId, name: connections.name, accountId: authAccount.id, userId: authAccount.userId, canRefresh: isNotNull(authAccount.refreshToken), refreshTokenExpiresAt: authAccount.refreshTokenExpiresAt })
		.from(connections)
		.leftJoin(authAccount, and(eq(authAccount.id, connections.authAccountId), eq(authAccount.providerId, connections.provider)))
		.where(and(eq(connections.id, connectionId), eq(connections.ownerId, ownerId)))
		.limit(1);
	if (!row || (row.provider !== "tiktok" && row.provider !== "instagram")) throw new AutopostError("connection_missing", false);
	const reconnect = new AutopostError(`${row.provider}_reconnect_required`, false);
	if (!row.accountId || !row.userId || !(await isOnCreatorTeam(ownerId, row.userId))) throw reconnect;
	let accessToken: string;
	try {
		accessToken = await readAccessToken(row.provider, row.accountId, row.userId);
	} catch (error) {
		if (error instanceof Error && error.message === "PROVIDER_CREDENTIAL_CAPACITY_UNAVAILABLE") throw new AutopostError(`${row.provider}_unavailable`);
		// TikTok's tokens last a day, so a refresh that fails once is no reason to ask for a new connection.
		if (row.provider === "tiktok" && row.canRefresh && (!row.refreshTokenExpiresAt || row.refreshTokenExpiresAt > new Date())) throw new AutopostError("tiktok_token_unavailable");
		throw reconnect;
	}
	signal.throwIfAborted();
	return run({ accessToken, externalId: row.externalId, name: row.name });
}
