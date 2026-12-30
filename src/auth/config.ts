import { trackServerProductEvent } from "@/server/umami";
import { recordConversionOperation } from "@/server/conversion-health";
import { queueIdentityEmail } from "@/server/notifications/identity-events";
import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { APIError, createAuthMiddleware, getSessionFromCtx, getOAuthState } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP, magicLink, oAuthProxy, organization } from "better-auth/plugins";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { admitAutopostAccount, autopostAccountProviders, autopostGenericProviders, autopostSocialProviders, isAutopostAccountProvider, type AutopostAccount, withoutDiscord } from "./autopost-providers";
import { eventGoogleProviders } from "./google-connections";
import { and, eq, gt, inArray } from "drizzle-orm";
import { creatorIdentityLinksTable, usersTable } from "@/db/schema";
import { passkey } from "@better-auth/passkey";
import { db } from "@/db/client";
import * as schema from "@/db/auth-schema";
import { TWITCH_ADDITIONAL_SCOPES } from "./providers/twitch";
import { refreshTwitchAccessToken } from "./providers/twitch-refresh";
import { admitTwitchSignIn, readTwitchAccount, type TwitchSignIn } from "./providers/twitch-sign-in";
import { checkTwitchConnection, undoTwitchConnection } from "./providers/twitch-team-member";
import { getConfirmedEmail } from "./confirmed-email";
import { isPlaceholderEmail, placeholderEmail } from "./placeholder-email";
import { refreshEmailFromTwitch } from "./providers/twitch-email-refresh";
import { findTeamWorkspace } from "./workspace-landing";
import { betterAuthOrganizationRoles, clipifyAccessControl } from "./organization-access";
import { EMAIL_OTP_POLICY } from "./credential-policy";
import { sendAuthOtp, sendTeamInvitation } from "./transactional-mail";
import { resolveBaseUrl } from "@/app/lib/baseUrl";
import { requiredAuthSetting } from "./environment";
import { evaluateRoleAssignment } from "./role-assignment-policy";
import { createMcpPlugins } from "./mcp-options";
import { providerGrantOptions } from "@/server/mcp/grants";
import { withResourceSeedErrorCompatibility } from "./resource-seed-adapter";
import { toPublicResourceError } from "@/server/resources/errors";

/** Preview deployments finish provider callbacks through the OAuth proxy; its older path stays routable until Better Auth removes it. */
const LEGACY_OAUTH_PROXY_PATH = "/oauth-proxy-callback";

function isOAuthCallback(path?: string) {
	return path === LEGACY_OAUTH_PROXY_PATH || Boolean(path?.startsWith("/callback/"));
}

/** A direct or proxied Twitch callback that signs someone in, as opposed to token refreshes and explicit account linking. */
async function isTwitchSignInCallback(account: { providerId: string }, context?: { path?: string; params?: Record<string, string | undefined> } | null) {
	if (account.providerId !== "twitch") return false;
	const path = context?.path;
	const isTwitchRoute = (path === "/callback/:id" || path === "/callback/:id/oauth-proxy") && context?.params?.id === "twitch";
	if (!isTwitchRoute && path !== "/callback/twitch" && path !== LEGACY_OAUTH_PROXY_PATH) return false;
	return !(await getOAuthState())?.link;
}

/** What admitTwitchSignIn decided for the sign-in that is running. */
async function currentTwitchSignIn() {
	// Users created outside an OAuth callback, such as by an email code, have no OAuth state.
	const state = await getOAuthState().catch(() => null);
	return state?.serverContext?.twitchSignIn as TwitchSignIn | undefined;
}

/** The provider-verified authorization request of a sign-up that started inside an AI app. */
async function currentAuthorizationQuery() {
	const state = await getOAuthState().catch(() => null);
	const query = state?.serverContext?.query;
	return typeof query === "string" ? query : undefined;
}

async function recordRunnerAccount(account: { id: string; userId: string; providerId: string; scope?: string | null }, path?: string) {
	if (!isOAuthCallback(path)) return false;
	const state = await getOAuthState();
	if (state?.link?.userId !== account.userId || !state.runnerConnectionIntent) return false;
	const { recordStreamingAccount } = await import("@/server/runner/provider-connections");
	const { ProviderRequestError } = await import("@/server/runner/provider-api");
	try {
		await recordStreamingAccount(account, state.runnerConnectionIntent);
	} catch (error) {
		if (!(error instanceof ProviderRequestError) && toPublicResourceError(error).code === "SERVICE_UNAVAILABLE") throw error;
	}
	return true;
}

/** Finishes a connection the Automations page started, once Better Auth has saved the account. */
async function recordAutopostConnection(account: { id: string; userId: string; providerId: string }, path?: string) {
	if (!isAutopostAccountProvider(account.providerId) || !isOAuthCallback(path)) return;
	const state = await getOAuthState();
	if (state?.serverContext?.discordPerson && state.link?.userId === account.userId) return (await import("@/server/autopost/discord-person")).recordDiscordPerson(account);
	const autopostAccount = state?.serverContext?.autopostAccount as AutopostAccount | undefined;
	if (!autopostAccount || state?.link?.userId !== account.userId || typeof state.autopostConnectionIntent !== "string") return;
	const { recordAutopostAccount } = await import("@/server/autopost/oauth");
	try {
		await recordAutopostAccount(account, state.autopostConnectionIntent, autopostAccount);
	} catch (error) {
		// Lost access is reported by the page that waits for the result.
		if (toPublicResourceError(error).code === "SERVICE_UNAVAILABLE") throw error;
	}
}

const resolvedBaseUrl = resolveBaseUrl();
const baseURL = resolvedBaseUrl.origin;
const productionURL = "https://clipify.us";
const isLoopbackOrigin = ["localhost", "127.0.0.1", "::1"].includes(resolvedBaseUrl.hostname);
const oauthProxySecret = process.env.OAUTH_PROXY_SECRET?.trim() || undefined;

export const auth = betterAuth({
	appName: "Clipify",
	baseURL,
	trustedOrigins: [baseURL, productionURL, "https://www.clipify.us", "http://localhost:3000", "https://*.clipify.cloud.thedannicraft.de"],
	secret: requiredAuthSetting("BETTER_AUTH_SECRET", "JWT_SECRET"),
	database: withResourceSeedErrorCompatibility(
		drizzleAdapter(db, {
			provider: "pg",
			schemaName: "auth",
			schema,
		}),
	),
	socialProviders: {
		twitch: {
			clientId: requiredAuthSetting("TWITCH_CLIENT_ID"),
			clientSecret: requiredAuthSetting("TWITCH_CLIENT_SECRET"),
			scope: TWITCH_ADDITIONAL_SCOPES,
			refreshAccessToken: refreshTwitchAccessToken,
			// People are recognized by their Twitch ID, so Better Auth never gets an address to match on.
			// validateUserInfo reads the real one from the profile, on the deployment that keeps the login.
			mapProfileToUser: (profile) => ({ email: placeholderEmail(profile.sub), emailVerified: false }),
		},
		...(process.env.YOUTUBE_CLIENT_ID?.trim() && process.env.YOUTUBE_CLIENT_SECRET?.trim()
			? {
					google: { clientId: process.env.YOUTUBE_CLIENT_ID.trim(), clientSecret: process.env.YOUTUBE_CLIENT_SECRET.trim(), accessType: "offline" as const, prompt: "consent" as const, disableSignUp: true, includeGrantedScopes: false },
				}
			: {}),
		...autopostSocialProviders(),
	},
	user: {
		validateUserInfo: async ({ user, source }, context) => {
			const providerId = source.oauth?.providerId;
			if (isAutopostAccountProvider(providerId)) {
				const state = await getOAuthState();
				const admitted = await admitAutopostAccount(providerId, source, state);
				if ("error" in admitted) return admitted;
				// This request-local state is already consumed and is never sent back to the provider.
				if (state) state.serverContext = { ...state.serverContext, ...("person" in admitted ? { discordPerson: true } : { autopostAccount: admitted.account }) };
				return;
			}
			if (source.method === "oauth" && providerId === "twitch" && source.action !== "link-account") {
				const state = await getOAuthState();
				if (!state || !context) return { error: "unable_to_get_user_info", errorDescription: "The sign-in could not be completed." };
				const decision = await admitTwitchSignIn(context.context, readTwitchAccount(source.oauth?.profile), source.action === "sign-in" && typeof user.id === "string" ? user.id : null, typeof state.invitationId === "string" ? state.invitationId : undefined);
				if (decision && "error" in decision) return decision;
				// This request-local state is already consumed and is never sent back to the provider.
				if (decision) state.serverContext = { ...state.serverContext, twitchSignIn: decision };
			}
			let keepsAccount = false;
			if (source.method === "oauth" && providerId === "twitch" && source.action === "link-account") {
				const state = await getOAuthState();
				if (!state?.link || state.runnerConnectionIntent) return;
				const twitch = readTwitchAccount(source.oauth?.profile);
				if (!context || !source.oauth?.profile?.sub) return { error: "unable_to_get_user_info", errorDescription: "Twitch did not answer." };
				if (state.emailRefresh) {
					const rejection = await refreshEmailFromTwitch(context, twitch, source.oauth.profile.sub, state.link);
					if (rejection) return rejection;
				} else {
					const { rejection, joined } = await checkTwitchConnection(context, { id: String(source.oauth.profile.sub) }, state.link.userId);
					if (rejection) return rejection;
					if (!joined) return;
					state.serverContext = { ...state.serverContext, joinedLogins: true };
				}
				keepsAccount = true;
			}
			if ((source.action !== "sign-in" && !keepsAccount) || source.method !== "oauth" || (providerId !== "twitch" && providerId !== "google")) return;
			const state = await getOAuthState();
			if (!state || (state.link && !keepsAccount) || typeof user.id !== "string" || typeof source.oauth?.profile?.sub !== "string") return;
			const authUserId = user.id;
			const providerAccountId = source.oauth.profile.sub;
			const readAccount = async () =>
				(
					await db
						.select()
						.from(schema.account)
						.where(and(eq(schema.account.userId, authUserId), eq(schema.account.providerId, providerId), eq(schema.account.accountId, providerAccountId)))
						.limit(1)
				)[0];
			let account = await readAccount();
			const requiredScopes = providerId === "google" ? ["https://www.googleapis.com/auth/youtube.force-ssl"] : ["channel:read:stream_key", "channel:manage:broadcast"];
			const scopes = (account?.scope ?? "").split(/[ ,]+/);
			if (!account || !requiredScopes.every((scope) => scopes.includes(scope))) return;
			if (providerId === "twitch" && account.accessTokenExpiresAt && account.accessTokenExpiresAt.getTime() - Date.now() < 60_000) {
				const { twitchGrantWasRejected } = await import("@/server/provider-credentials");
				if (await twitchGrantWasRejected(providerAccountId, authUserId)) {
					// Keeping a grant Twitch no longer accepts would block every sign-in. The Runner asks to reconnect instead.
					state.serverContext = { ...state.serverContext, signInScopes: scopes.filter((scope) => !requiredScopes.includes(scope)).join(",") };
					return;
				}
				// The check may have renewed the saved tokens.
				account = (await readAccount()) ?? account;
			}
			// This request-local state is already consumed and is never sent back to the provider.
			state.serverContext = { ...state.serverContext, runnerAccountTokens: { accessToken: account.accessToken, refreshToken: account.refreshToken, accessTokenExpiresAt: account.accessTokenExpiresAt, refreshTokenExpiresAt: account.refreshTokenExpiresAt } };
		},
	},
	session: {
		cookieCache: { enabled: false },
		freshAge: 5 * 60,
	},
	account: {
		encryptOAuthTokens: true,
		updateAccountOnSignIn: true,
		// MCP callbacks can exceed the browser's 4 KB cookie limit.
		storeStateStrategy: "database",
		accountLinking: {
			enabled: true,
			disableImplicitLinking: true,
			// A signed-in person may connect a Twitch account whose email is not verified, and posting accounts have none.
			trustedProviders: ["twitch", ...autopostAccountProviders],
			allowDifferentEmails: true,
			updateUserInfoOnLink: false,
			// Email OTP remains available even when every social account is unlinked.
			allowUnlinkingAll: true,
		},
	},
	databaseHooks: {
		session: {
			create: {
				before: async (session) => {
					if (session.activeOrganizationId) return;
					const activeOrganizationId = await findTeamWorkspace(session.userId);
					if (activeOrganizationId) return { data: { ...session, activeOrganizationId } };
				},
				after: async (session) => {
					recordConversionOperation("authSessionCreated");
					trackServerProductEvent(session.userId, "auth_completed", { source: "session" });
					await db
						.update(usersTable)
						.set({ lastLogin: new Date() })
						.where(inArray(usersTable.id, db.select({ creatorId: creatorIdentityLinksTable.creatorId }).from(creatorIdentityLinksTable).where(eq(creatorIdentityLinksTable.authUserId, session.userId))));
				},
			},
		},
		account: {
			create: {
				after: async (account, context) => {
					await recordAutopostConnection(account, context?.path);
					const runnerConnection = await recordRunnerAccount(account, context?.path);
					if (account.providerId === "twitch" && !runnerConnection) {
						const { completeTwitchSignIn } = await import("@/server/creator-onboarding");
						const state = isOAuthCallback(context?.path) ? await getOAuthState() : null;
						if (context && state?.link) {
							try {
								await completeTwitchSignIn(account.accountId, account.userId);
							} catch (error) {
								await undoTwitchConnection(account, error);
								const errorUrl = new URL(state.errorURL ?? "/dashboard/settings/security", baseURL);
								errorUrl.searchParams.set("error", "twitch_setup_failed");
								throw context.redirect(errorUrl.href);
							}
							await queueIdentityEmail(state.link.email, { type: "security", change: "twitch-connected" }, `security:${randomUUID()}`);
							return;
						}
						await completeTwitchSignIn(account.accountId, account.userId, await currentTwitchSignIn(), await currentAuthorizationQuery());
					}
					if (!runnerConnection && (await isTwitchSignInCallback(account, context))) {
						const { restoreTwitchAccountAccess } = await import("@/server/notifications/twitch-account-access");
						await restoreTwitchAccountAccess(account.userId);
					}
				},
			},
			update: {
				before: async (account, context) => {
					if ((account.providerId !== "twitch" && account.providerId !== "google") || !isOAuthCallback(context?.path)) return;
					const state = await getOAuthState();
					const signInScopes = state?.serverContext?.signInScopes;
					if (typeof signInScopes === "string") return { data: { ...account, scope: signInScopes } };
					const preserved = state?.serverContext?.runnerAccountTokens;
					if (!preserved || (state?.link && !state.emailRefresh && !state.serverContext?.joinedLogins)) return;
					return { data: { ...account, ...preserved } };
				},
				after: async (account, context) => {
					await recordAutopostConnection(account, context?.path);
					const runnerConnection = await recordRunnerAccount(account, context?.path);
					const state = isOAuthCallback(context?.path) ? await getOAuthState() : null;
					if (state?.link && state.serverContext?.joinedLogins) await queueIdentityEmail(state.link.email, { type: "security", change: "twitch-connected" }, `security:${randomUUID()}`);
					if (!runnerConnection && (await isTwitchSignInCallback(account, context))) {
						const { completeTwitchSignIn } = await import("@/server/creator-onboarding");
						await completeTwitchSignIn(account.accountId, account.userId, await currentTwitchSignIn(), await currentAuthorizationQuery());
						const { restoreTwitchAccountAccess } = await import("@/server/notifications/twitch-account-access");
						await restoreTwitchAccountAccess(account.userId);
					}
				},
			},
			delete: {
				before: async (account) => {
					const { isPrimaryTwitchAccount } = await import("@/server/primary-twitch-account");
					if (await isPrimaryTwitchAccount(account)) throw new APIError("BAD_REQUEST", { code: "PRIMARY_TWITCH_ACCOUNT_REQUIRED", message: "Your primary Twitch account is required for Clipify." });
				},
				after: async (account) => {
					const { disconnectStreamingConnectionsForAuthAccount } = await import("@/server/runner/provider-connections");
					await disconnectStreamingConnectionsForAuthAccount({ id: account.id, userId: account.userId });
				},
			},
		},
		user: {
			create: {
				before: async (user) => {
					const signIn = await currentTwitchSignIn();
					if (signIn) return { data: { ...user, email: signIn.signInEmail, emailVerified: signIn.confirmed } };
				},
				after: async (user) => {
					const signIn = await currentTwitchSignIn();
					const email = signIn ? signIn.contactConfirmed && signIn.contactEmail : user.email;
					if (email) await queueIdentityEmail(email, { type: "welcome", name: user.name }, `welcome:${user.id}`);
				},
			},
			update: {
				after: async (user, context) => {
					const { syncCreatorProfile } = await import("@/server/creator-onboarding");
					await syncCreatorProfile(user.id);
					const session = context?.context.session;
					const previousEmail = session?.user.id === user.id ? session.user.email : null;
					if (previousEmail && previousEmail !== user.email && !isPlaceholderEmail(previousEmail) && !isPlaceholderEmail(user.email)) {
						const key = randomUUID();
						await Promise.all([previousEmail, user.email].map((email) => queueIdentityEmail(email, { type: "security", change: "email-changed" }, `email-change:${key}:${email === previousEmail ? "old" : "new"}`)));
					}
				},
			},
		},
	},
	rateLimit: {
		enabled: true,
		storage: "database",
		modelName: "rateLimit",
		window: 60,
		max: 100,
		customRules: {
			"/sign-in/social": { window: 60, max: 10 },
			"/email-otp/send-verification-otp": { window: 10 * 60, max: 3 },
			"/sign-in/email-otp": { window: 10 * 60, max: 5 },
			"/passkey/*": { window: 60, max: 10 },
		},
	},
	hooks: {
		after: createAuthMiddleware(async (context) => {
			const change = context.path === "/passkey/verify-registration" ? "passkey-added" : context.path === "/passkey/delete-passkey" ? "passkey-removed" : null;
			if (!change || context.context.returned instanceof APIError) return;
			const result = context.context.returned as { status?: boolean; id?: string } | null;
			if (!result || (change === "passkey-removed" ? result.status !== true : !result.id)) return;
			const session = await getSessionFromCtx(context);
			const email = session && (await getConfirmedEmail(session.user.id));
			if (email) await queueIdentityEmail(email, { type: "security", change }, `security:${randomUUID()}`);
		}),
		before: createAuthMiddleware(async (context) => {
			if (context.path === "/passkey/generate-register-options" || context.path === "/passkey/verify-registration") {
				const session = await getSessionFromCtx(context);
				if (session && !(await getConfirmedEmail(session.user.id))) throw new APIError("FORBIDDEN", { code: "EMAIL_CONFIRMATION_REQUIRED", message: "Confirm your email before you add a passkey." });
				return;
			}
			if (context.path !== "/organization/update-member-role" && context.path !== "/organization/invite-member") return;
			const body = context.body as { organizationId?: unknown; memberId?: unknown; role?: unknown };
			const requestedRole = typeof body.role === "string" ? body.role : Array.isArray(body.role) && body.role.every((role): role is string => typeof role === "string") ? body.role.join(",") : null;
			if (!requestedRole || (context.path === "/organization/update-member-role" && typeof body.memberId !== "string")) return;

			const session = await getSessionFromCtx(context);
			const organizationId = typeof body.organizationId === "string" ? body.organizationId : session?.session.activeOrganizationId;
			if (!session || !organizationId) return;

			const [actorMember] = await db
				.select({ id: schema.member.id, role: schema.member.role })
				.from(schema.member)
				.where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, session.user.id)))
				.limit(1);
			if (!actorMember) return;

			const targetMember =
				context.path === "/organization/update-member-role"
					? (
							await db
								.select({ id: schema.member.id })
								.from(schema.member)
								.where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.id, body.memberId as string)))
								.limit(1)
						)[0]
					: undefined;
			const requestedRoleNames = requestedRole
				.split(",")
				.map((role) => role.trim())
				.filter(Boolean);
			const actorRoleNames = actorMember.role
				.split(",")
				.map((role) => role.trim())
				.filter(Boolean);
			const dynamicRoleNames = [...new Set([...actorRoleNames, ...requestedRoleNames])].filter((role) => !Object.prototype.hasOwnProperty.call(betterAuthOrganizationRoles, role));
			const dynamicRoleRows = dynamicRoleNames.length
				? await db
						.select({ role: schema.organizationRole.role, permission: schema.organizationRole.permission })
						.from(schema.organizationRole)
						.where(and(eq(schema.organizationRole.organizationId, organizationId), inArray(schema.organizationRole.role, dynamicRoleNames)))
				: [];
			const dynamicRoles = new Map(
				dynamicRoleRows.map((role) => {
					try {
						return [role.role, JSON.parse(role.permission) as Record<string, string[]>] as const;
					} catch {
						return [role.role, {}] as const;
					}
				}),
			);
			const decision = evaluateRoleAssignment({ actorMemberId: actorMember.id, targetMemberId: targetMember?.id, actorRole: actorMember.role, requestedRole, dynamicRoles });
			if (!decision.allowed) throw new APIError("FORBIDDEN", { code: decision.code, message: decision.code });
		}),
	},
	plugins: [
		genericOAuth({ config: [...eventGoogleProviders(), ...autopostGenericProviders()] }),
		...createMcpPlugins({ origin: baseURL, options: providerGrantOptions }),
		magicLink({
			expiresIn: 7 * 24 * 60 * 60,
			storeToken: "hashed",
			sendMagicLink: async ({ email, url, metadata }) => {
				const invitationId = typeof metadata?.invitationId === "string" ? metadata.invitationId : "";
				if (!invitationId) return;
				const rows = await db
					.select({ invitationEmail: schema.invitation.email, organizationName: schema.organization.name })
					.from(schema.invitation)
					.innerJoin(schema.organization, eq(schema.invitation.organizationId, schema.organization.id))
					.where(and(eq(schema.invitation.id, invitationId), eq(schema.invitation.status, "pending"), gt(schema.invitation.expiresAt, new Date())))
					.limit(1);
				const pendingInvitation = rows[0];
				if (!pendingInvitation || pendingInvitation.invitationEmail.toLowerCase() !== email.toLowerCase()) return;
				await sendTeamInvitation({ email: pendingInvitation.invitationEmail, invitationUrl: url, organizationName: pendingInvitation.organizationName });
			},
		}),
		withoutDiscord(
			oAuthProxy({
				// Next.js can expose the container's HTTP origin behind the reverse proxy.
				// Use the configured public origin so production sign-ins skip proxying.
				currentURL: baseURL,
				// Twitch accepts the registered localhost callback directly. Only remote
				// non-production deployments need to traverse the stable production URL.
				productionURL: isLoopbackOrigin ? baseURL : productionURL,
				secret: oauthProxySecret,
				maxAge: 60,
			}),
		),
		emailOTP({
			expiresIn: EMAIL_OTP_POLICY.expiresInSeconds,
			allowedAttempts: EMAIL_OTP_POLICY.allowedAttempts,
			resendStrategy: EMAIL_OTP_POLICY.resendStrategy,
			storeOTP: EMAIL_OTP_POLICY.storage,
			disableSignUp: false,
			changeEmail: { enabled: true, verifyCurrentEmail: true },
			sendVerificationOTP: sendAuthOtp,
		}),
		passkey({
			rpName: "Clipify",
			rpID: resolvedBaseUrl.hostname,
			origin: resolvedBaseUrl.origin,
		}),
		organization({
			ac: clipifyAccessControl,
			roles: betterAuthOrganizationRoles,
			dynamicAccessControl: { enabled: true },
			invitationExpiresIn: 7 * 24 * 60 * 60,
			cancelPendingInvitationsOnReInvite: true,
			requireEmailVerificationOnInvitation: true,
			organizationHooks: {
				afterAcceptInvitation: async ({ user, organization, invitation }) => queueIdentityEmail(user.email, { type: "organization-membership", organizationName: organization.name, status: "joined" }, `organization-joined:${invitation.id}`),
				afterRemoveMember: async ({ user, organization, member }) => {
					const email = await getConfirmedEmail(user.id);
					if (email) await queueIdentityEmail(email, { type: "organization-membership", organizationName: organization.name, status: "removed" }, `organization-removed:${member.id}`);
				},
			},
		}),
		nextCookies(),
	],
});

// Better Auth owns auth records; its account hook completes Clipify setup in one
// Drizzle transaction. Failed setup is retried on the next Twitch sign-in.
