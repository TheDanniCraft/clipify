import { APIError, createAuthMiddleware } from "better-auth/api";
import { getOAuthProviderApi } from "@better-auth/oauth-provider";
import { jwt } from "better-auth/plugins";
import { mcp, type McpOptions } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import type { BetterAuthPlugin } from "better-auth";

import { IDENTITY_SCOPES as IDENTITY_SCOPE_LIST, isIdentityRequest as identityOnly, MCP_SCOPES } from "@/server/mcp/scopes";
import { connectedAppResource, CONNECTED_APP_SCOPE, requireConnectedAppAdmin } from "@/server/connected-apps/oauth-policy";
export { MCP_SCOPES } from "@/server/mcp/scopes";

function validCallback(value: unknown): boolean {
	if (typeof value !== "string" || value.includes("*")) return false;
	try {
		const url = new URL(value);
		return !url.username && !url.password && !url.hash && (url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)));
	} catch {
		return false;
	}
}

/** Bound DNS/header waits; the provider retains its own bounded metadata body validation. */
const boundedClientMetadataFetch: typeof fetchClientMetadataResource = async (input, init) => {
	const controller = new AbortController();
	const parent = init?.signal ?? (input instanceof Request ? input.signal : undefined);
	let interrupt!: (error: Error) => void;
	const interrupted = new Promise<never>((_, reject) => {
		interrupt = reject;
	});
	const stop = () => {
		interrupt(new Error("METADATA_FETCH_UNAVAILABLE"));
		controller.abort();
	};
	parent?.addEventListener("abort", stop, { once: true });
	const timer = setTimeout(stop, 10000);
	try {
		if (parent?.aborted) throw new Error("METADATA_FETCH_UNAVAILABLE");
		const response = await Promise.race([fetchClientMetadataResource(input, { ...init, signal: controller.signal }), interrupted]);
		// The provider rejects these responses before acquiring their body reader.
		if (response.status !== 304 && (response.status !== 200 || !/^application\/(?:[-\w.]+\+)?json\s*(?:;|$)/i.test(response.headers.get("content-type") ?? ""))) void response.body?.cancel().catch(() => {});
		return response;
	} finally {
		clearTimeout(timer);
		parent?.removeEventListener("abort", stop);
	}
};

const IDENTITY_SCOPES: string[] = [...IDENTITY_SCOPE_LIST];

const MAX_REGISTRATION_BYTES = 256 * 1024;

async function readRegistrationBody(request: Request): Promise<Uint8Array> {
	const declared = request.headers.get("content-length");
	if (!request.body || request.signal.aborted || (declared && /^\d+$/.test(declared) && Number(declared) > MAX_REGISTRATION_BYTES)) {
		void request.body?.cancel().catch(() => {});
		throw new Error("INVALID_REGISTRATION_BODY");
	}
	const reader = request.body.getReader();
	let interrupt!: (error: Error) => void;
	const interrupted = new Promise<never>((_, reject) => {
		interrupt = reject;
	});
	const stop = () => {
		interrupt(new Error("INVALID_REGISTRATION_BODY"));
		void reader.cancel().catch(() => {});
	};
	request.signal.addEventListener("abort", stop, { once: true });
	const timer = setTimeout(stop, 10000);
	let complete = false;
	try {
		if (request.signal.aborted) stop();
		const chunks: Uint8Array[] = [];
		let size = 0;
		while (true) {
			const next = await Promise.race([reader.read(), interrupted]);
			if (next.done) break;
			size += next.value.byteLength;
			if (size > MAX_REGISTRATION_BYTES) throw new Error("INVALID_REGISTRATION_BODY");
			chunks.push(next.value);
		}
		if (request.signal.aborted) throw new Error("INVALID_REGISTRATION_BODY");
		complete = true;
		return Buffer.concat(chunks, size);
	} finally {
		clearTimeout(timer);
		request.signal.removeEventListener("abort", stop);
		if (!complete) void reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

// Registration grants identity only. Keep third-party callbacks out of trustedOrigins.
const registrationBoundary: BetterAuthPlugin = {
	id: "clipify-mcp-registration",
	onRequest: async (request) => {
		if (!new URL(request.url).pathname.endsWith("/oauth2/register") || request.method !== "POST") return;
		let body: Record<string, unknown>;
		let bytes: Uint8Array;
		try {
			bytes = await readRegistrationBody(request);
			body = JSON.parse(new TextDecoder().decode(bytes));
		} catch {
			return { response: Response.json({ error: "invalid_client_metadata" }, { status: 400 }) };
		}
		if (!body || typeof body !== "object" || Array.isArray(body)) return { response: Response.json({ error: "invalid_client_metadata" }, { status: 400 }) };
		const valid = Array.isArray(body.redirect_uris) && body.redirect_uris.length > 0 && body.redirect_uris.length <= 10 && body.redirect_uris.every(validCallback) && (!body.grant_types || (Array.isArray(body.grant_types) && body.grant_types.every((value) => ["authorization_code", "refresh_token"].includes(value)))) && (!body.scope || (typeof body.scope === "string" && body.scope.split(" ").every((scope) => [...MCP_SCOPES, "offline_access"].includes(scope as (typeof MCP_SCOPES)[number]))));
		if (!valid) return { response: Response.json({ error: "invalid_client_metadata" }, { status: 400 }) };
		try {
			const { consumeMcpRateLimit, getMcpNetworkSignal, getMcpRateLimits } = await import("@/server/mcp/rate-limit");
			const decision = await consumeMcpRateLimit({ kind: "registration", network: getMcpNetworkSignal(request), limits: getMcpRateLimits() });
			if (!decision.allowed) return { response: Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(decision.retryAfterSeconds) } }) };
		} catch {
			return { response: Response.json({ error: "temporarily_unavailable" }, { status: 503 }) };
		}
		// Avoid copying private Request state from Next.js proxies on Node 24.
		return { request: new Request(request.url, { method: request.method, headers: request.headers, signal: request.signal, body: Buffer.from(bytes) }) };
	},
};

export function createMcpPlugins(input: { origin: string; options?: Partial<McpOptions> }): BetterAuthPlugin[] {
	const origin = new URL(input.origin).origin;
	const options: McpOptions = {
		...input.options,
		loginPage: "/login",
		consentPage: "/auth/mcp/consent",
		resource: `${origin}/mcp`,
		scopes: [...MCP_SCOPES, "offline_access", ...IDENTITY_SCOPES],
		clientRegistrationDefaultScopes: [...MCP_SCOPES, "offline_access"],
		clientRegistrationAllowedScopes: [...MCP_SCOPES, "offline_access"],
		grantTypes: ["authorization_code", "refresh_token", "client_credentials"],
		resources: [...(input.options?.resources ?? []), { identifier: `${origin}/mcp`, allowedScopes: [...MCP_SCOPES, "offline_access"] }, { identifier: `${origin}/api/auth/oauth2/userinfo`, allowedScopes: IDENTITY_SCOPES, accessTokenTtl: 300 }, { identifier: connectedAppResource(origin), allowedScopes: [CONNECTED_APP_SCOPE], accessTokenTtl: 300 }],
		refreshTokenReuseInterval: 0,
		allowDynamicClientRegistration: true,
		allowUnauthenticatedClientRegistration: true,
	};
	// Sign in with Clipify: connected apps such as Babbler Awards recognise the
	// same person across a Clipify and a direct Twitch login by this ID.
	const twitchIdentityClaims = async (user: { id: string }, scopes: readonly string[]) => {
		if (!scopes.includes("profile")) return {};
		// Load lazily: the auth configuration must not open the database pool at import time.
		const [{ eq }, { db }, { creatorIdentityLinksTable }] = await Promise.all([import("drizzle-orm"), import("@/db/client"), import("@/db/schema")]);
		const [link] = await db.select({ creatorId: creatorIdentityLinksTable.creatorId }).from(creatorIdentityLinksTable).where(eq(creatorIdentityLinksTable.authUserId, user.id)).limit(1);
		return link ? { twitch_user_id: link.creatorId } : {};
	};
	options.customIdTokenClaims = async (info) => ({ ...((await input.options?.customIdTokenClaims?.(info)) ?? {}), ...(await twitchIdentityClaims(info.user, info.scopes)) });
	options.customUserInfoClaims = async (info) => ({ ...((await input.options?.customUserInfoClaims?.(info)) ?? {}), ...(await twitchIdentityClaims(info.user, info.scopes)) });
	if (input.options?.postLogin) {
		const postLogin = input.options.postLogin;
		options.postLogin = { ...postLogin, consentReferenceId: async (context) => (identityOnly(context.scopes) ? undefined : postLogin.consentReferenceId?.(context)) };
	}
	options.clientPrivileges = async (context) => {
		if (context.action === "configure-client-credentials-scopes") {
			try {
				await requireConnectedAppAdmin(context.headers, true);
			} catch {
				return false;
			}
		}
		return input.options?.clientPrivileges ? input.options.clientPrivileges(context) : true;
	};
	options.resourcePrivileges = async (context) => {
		try {
			await requireConnectedAppAdmin(context.headers, true);
		} catch {
			return false;
		}
		return input.options?.resourcePrivileges ? input.options.resourcePrivileges(context) : true;
	};
	options.customAccessTokenClaims = async (info) => {
		if (info.resources?.includes(`${origin}/api/auth/oauth2/userinfo`)) {
			if (!info.user || info.referenceId || info.resources.length !== 1 || !identityOnly(info.scopes)) throw new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: "Identity authorization is unavailable" });
			return { clipify_identity: true };
		}
		if (info.user === undefined && !info.referenceId && info.resources?.length === 1 && info.resources[0] === connectedAppResource(origin) && info.scopes.length > 0 && info.scopes.every((scope) => scope === CONNECTED_APP_SCOPE)) return { clipify_application: true };
		if (!info.user || info.resources?.includes(connectedAppResource(origin))) throw new APIError("BAD_REQUEST", { error: "invalid_grant", error_description: "Application authorization is unavailable" });
		return (await input.options?.customAccessTokenClaims?.(info)) ?? {};
	};
	const provider = mcp(options);
	const persistentAccess: BetterAuthPlugin = {
		id: "clipify-mcp-persistent-access",
		hooks: {
			before: [
				{
					matcher: (ctx) => ctx.path === "/oauth2/authorize",
					handler: createAuthMiddleware(async (ctx) => {
						const parameters = ctx.method === "POST" ? ctx.body : ctx.query;
						if (!parameters || parameters.sig || parameters.request || parameters.request_uri || parameters.response_type !== "code" || typeof parameters.client_id !== "string" || typeof parameters.scope !== "string") return;
						const resources = Array.isArray(parameters.resource) ? parameters.resource : [parameters.resource];
						if (resources.length !== 1 || resources[0] !== options.resource) return;
						const scopes = parameters.scope.split(" ").filter(Boolean);
						if (scopes.includes("offline_access")) return;
						const client = await getOAuthProviderApi(ctx, provider.options).getClient(parameters.client_id);
						if (!client || client.disabled || (client.scopes && !client.scopes.includes("offline_access"))) return;
						// Add refresh consent before the provider signs state; never rewrite signed continuations.
						return { context: { [ctx.method === "POST" ? "body" : "query"]: { ...parameters, scope: [...scopes, "offline_access"].join(" ") } } };
					}),
				},
			],
		},
	};
	return [registrationBoundary, persistentAccess, jwt({ jwt: { issuer: `${origin}/api/auth` } }), provider, cimd({ fetchClientMetadataResource: boundedClientMetadataFetch, metadataProfile: "mcp-2026-07-28" })];
}
