import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, gt, lt, or } from "drizzle-orm";
import { db, type DatabaseClient } from "@/db/client";
import { account as authAccount, session as authSession, verification as authVerification } from "@/db/auth-schema";
import { autopostConnectionStatesTable as states, autopostConnectionsTable as connections } from "@/db/schema";
import { autopostAccountProviders, isAutopostAccountProvider, type AutopostAccount, type AutopostAccountProvider } from "@/auth/autopost-providers";
import type { TrustedCreatorPrincipal } from "@/auth/authorize-operation";
import { authorizeLockedMutation } from "@/server/resources/mutation";
import { autopostProvidersFor } from "@/auth/autopost-access";
import { resolveBaseUrl } from "@lib/baseUrl";

export const connectableProviderSchema = z.enum(autopostAccountProviders);
const beginSchema = z.object({ ownerId: z.string().regex(/^[A-Za-z0-9_-]{1,255}$/), provider: connectableProviderSchema }).strict();
const INTENT = /^[A-Za-z0-9_-]{43}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const resultIdentifier = (intentDigest: string) => `autopost-connection:${intentDigest}`;

/**
 * Better Auth owns provider callbacks, state and preview proxying.
 * Previews send this state encrypted inside the provider URL, and Discord refuses request lines above 4094 bytes, so it stays short.
 */
export function autopostLinkRequest(provider: AutopostAccountProvider, origin: string, intent: string) {
	const path = `/automations/connect/${provider}`;
	return {
		provider,
		callbackURL: path,
		// Production answers a failed preview connection itself, so this one names its origin.
		errorCallbackURL: new URL(path, origin).href,
		disableRedirect: true,
		additionalData: { autopostConnectionIntent: intent },
		// Discord: install to a server, not to the person's own account.
		...(provider === "discord" ? { additionalParams: { integration_type: "0" } } : {}),
	};
}

export async function beginAutopostConnection(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db, requestHeaders?: Headers) {
	const parsed = beginSchema.safeParse(raw);
	if (!parsed.success) return { success: false as const, code: "INVALID_INPUT" as const, error: "Choose an account to connect." };
	if (principal.kind !== "session" || !principal.sessionId) return { success: false as const, code: "ACCESS_DENIED" as const, error: "Sign in to Clipify to connect an account." };
	const { ownerId, provider } = parsed.data;
	if (!(await autopostProvidersFor(principal.authUserId, client))[provider]) return { success: false as const, code: "PROVIDER_UNAVAILABLE" as const, error: "This connection is not available yet." };
	const intent = randomBytes(32).toString("base64url");
	const sessionId = principal.sessionId;
	await client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, ownerId, "creator:update", tx);
		// The popup is completed by session, so a session has one open request per provider.
		await tx.delete(states).where(or(lt(states.expiresAt, new Date()), and(eq(states.sessionId, sessionId), eq(states.provider, provider))));
		await tx.insert(states).values({ digest: digest(intent), ownerId, authUserId: principal.authUserId, sessionId, provider, expiresAt: new Date(Date.now() + 600_000) });
		authority.assertAuthorityCurrent();
	});
	const { auth } = await import("@/auth/config");
	const headers = requestHeaders ?? (await (await import("next/headers")).headers());
	try {
		const { url } = await auth.api.linkSocialAccount({ headers, body: autopostLinkRequest(provider, resolveBaseUrl().origin, intent) });
		return { success: true as const, url };
	} catch {
		await client.delete(states).where(eq(states.digest, digest(intent)));
		return { success: false as const, code: "PROVIDER_UNAVAILABLE" as const, error: "Could not start the connection. Please try again." };
	}
}

/** Called only after Better Auth persists the account its verified callback returned. */
export async function recordAutopostAccount(linked: { id: string; userId: string; providerId: string }, intent: string, account: AutopostAccount, client: DatabaseClient = db) {
	const provider = linked.providerId;
	if (!INTENT.test(intent) || !isAutopostAccountProvider(provider)) return;
	await client.transaction(async (tx) => {
		const [claim] = await tx
			.select({ intent: states, session: authSession })
			.from(states)
			.innerJoin(authSession, and(eq(authSession.id, states.sessionId), eq(authSession.userId, states.authUserId)))
			.where(and(eq(states.digest, digest(intent)), eq(states.provider, provider), eq(states.authUserId, linked.userId), gt(states.expiresAt, new Date()), gt(authSession.expiresAt, new Date())))
			.limit(1)
			.for("update", { of: states });
		if (!claim) return;
		const principal: TrustedCreatorPrincipal = { kind: "session", authUserId: linked.userId, sessionId: claim.session.id, authenticatedAt: claim.session.createdAt, organizationId: claim.session.activeOrganizationId };
		const authority = await authorizeLockedMutation(principal, claim.intent.ownerId, "creator:update", tx);
		const values = { ownerId: claim.intent.ownerId, provider, externalId: account.externalId, name: account.name, authAccountId: linked.id, updatedAt: new Date() };
		const [row] = await tx
			.insert(connections)
			.values(values)
			.onConflictDoUpdate({ target: [connections.ownerId, connections.provider, connections.externalId], set: values })
			.returning({ id: connections.id });
		// The bot posts with its own token, so the person's Discord tokens are not kept.
		if (provider === "discord") await tx.update(authAccount).set({ accessToken: null, refreshToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null }).where(eq(authAccount.id, linked.id));
		const identifier = resultIdentifier(claim.intent.digest);
		await tx.delete(authVerification).where(eq(authVerification.identifier, identifier));
		await tx.insert(authVerification).values({ id: randomUUID(), identifier, value: row.id, expiresAt: claim.intent.expiresAt });
		authority.assertAuthorityCurrent();
	});
}

/** Popup completion: only the signed-in session that started the connection can read its result, once. */
export async function completeAutopostConnection(principal: TrustedCreatorPrincipal, provider: AutopostAccountProvider, client: DatabaseClient = db) {
	if (principal.kind !== "session" || !principal.sessionId) return { success: false as const, code: "invalid" };
	const sessionId = principal.sessionId;
	return client.transaction(async (tx) => {
		const [claim] = await tx
			.select({ digest: states.digest })
			.from(states)
			.where(and(eq(states.provider, provider), eq(states.authUserId, principal.authUserId), eq(states.sessionId, sessionId), gt(states.expiresAt, new Date())))
			.orderBy(desc(states.expiresAt))
			.limit(1)
			.for("update");
		if (!claim) return { success: false as const, code: "expired" };
		await tx.delete(states).where(eq(states.digest, claim.digest));
		const [result] = await tx
			.delete(authVerification)
			.where(and(eq(authVerification.identifier, resultIdentifier(claim.digest)), gt(authVerification.expiresAt, new Date())))
			.returning({ connectionId: authVerification.value });
		return result ? { success: true as const, connectionId: result.connectionId } : { success: false as const, code: "provider_unavailable" };
	});
}
