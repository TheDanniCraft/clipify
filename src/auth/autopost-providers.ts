import type { oAuthProxy } from "better-auth/plugins";
import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";
import type { DiscordProfile, TiktokProfile } from "better-auth/social-providers";
import type { AutopostProvider } from "@lib/autopost";
import { isProductionEnvironment } from "../app/lib/appEnvironment";
import { placeholderEmail } from "./placeholder-email";

/** Accounts Clipify posts to. Better Auth links them; they never sign anyone in. */
export const autopostAccountProviders = ["discord", "tiktok", "instagram"] as const;
export type AutopostAccountProvider = (typeof autopostAccountProviders)[number];

export function isAutopostAccountProvider(providerId: unknown): providerId is AutopostAccountProvider {
	return autopostAccountProviders.some((provider) => provider === providerId);
}

const variables = { discord: ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"], tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"], instagram: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"] } as const;

export function autopostProviderConfiguration(provider: AutopostAccountProvider, environment: Readonly<Record<string, string | undefined>> = process.env) {
	const [id, secret] = variables[provider];
	const clientId = environment[id]?.trim();
	const clientSecret = environment[secret]?.trim();
	if (!clientId || !clientSecret) return null;
	const botToken = provider === "discord" ? environment.DISCORD_BOT_TOKEN?.trim() : undefined;
	if (provider === "discord" && !botToken) return null;
	return { clientId, clientSecret, botToken };
}

/** Built and tested on previews. In production only admins can use these until the platform has approved Clipify. */
const awaitingApproval: readonly AutopostProvider[] = ["tiktok", "instagram"];

/**
 * Destinations creators can use here. YouTube uses the Runner's Google connection. Production keeps the
 * TikTok and Instagram credentials to answer preview callbacks, so credentials alone do not open a destination.
 */
export function availableAutopostProviders(environment: Readonly<Record<string, string | undefined>> = process.env, { admin = false } = {}): Record<AutopostProvider, boolean> {
	const production = isProductionEnvironment(environment);
	const open = (provider: AutopostProvider) => !production || admin || !awaitingApproval.includes(provider);
	const configured = (provider: AutopostAccountProvider) => open(provider) && Boolean(autopostProviderConfiguration(provider, environment));
	return { discord: configured("discord"), youtube: open("youtube") && Boolean(environment.YOUTUBE_CLIENT_ID && environment.YOUTUBE_CLIENT_SECRET), tiktok: configured("tiktok"), instagram: configured("instagram") };
}

/** What a provider callback tells Clipify about the account it may post to. */
export type AutopostAccount = { externalId: string; name: string };
export type AutopostProfile = { subject: string; account: AutopostAccount } | { subject: string; person: true } | { subject: string; error: string };

function linkedUser(provider: AutopostAccountProvider, profile: AutopostProfile) {
	// These providers share no email, and Better Auth's preview proxy refuses a callback without one.
	return { name: "account" in profile ? profile.account.name : "", email: placeholderEmail(profile.subject, provider), emailVerified: false };
}

/** Previews use their own Discord app. Production does not have its secret, so Discord returns to the preview itself. */
export function withoutDiscord(proxy: ReturnType<typeof oAuthProxy>) {
	for (const hook of [...proxy.hooks.before, ...proxy.hooks.after]) {
		const matches = hook.matcher;
		hook.matcher = (context) => matches(context) && context.body?.provider !== "discord";
	}
	return proxy;
}

const accounts = () => import("@/server/autopost/provider-accounts");

/** Better Auth's own Discord and TikTok providers, limited to linking. */
export function autopostSocialProviders(environment: Readonly<Record<string, string | undefined>> = process.env) {
	const discord = autopostProviderConfiguration("discord", environment);
	const tiktok = autopostProviderConfiguration("tiktok", environment);
	return {
		...(discord
			? {
					discord: {
						clientId: discord.clientId,
						clientSecret: discord.clientSecret,
						disableDefaultScope: true,
						// `bot` adds Clipify to the chosen server; `identify` tells apart people who share a server.
						scope: ["identify", "bot", "applications.commands"],
						// View channel, send messages, embed links, attach files.
						permissions: 1024 | 2048 | 16384 | 32768,
						prompt: "consent" as const,
						disableSignUp: true,
						getUserInfo: async (tokens: { accessToken?: string; raw?: Record<string, unknown> }) => {
							const profile = await (await accounts()).readDiscordInstall(tokens);
							return profile && { user: linkedUser("discord", profile), data: { id: profile.subject, autopost: profile } as unknown as DiscordProfile };
						},
					},
				}
			: {}),
		...(tiktok
			? {
					tiktok: {
						clientKey: tiktok.clientId,
						clientSecret: tiktok.clientSecret,
						disableDefaultScope: true,
						scope: ["user.info.basic", "video.publish"],
						disableSignUp: true,
						getUserInfo: async (tokens: { accessToken?: string; scopes?: string[] }) => {
							const profile = await (await accounts()).readTikTokAccount(tokens);
							return profile && { user: linkedUser("tiktok", profile), data: { data: { user: { open_id: profile.subject } }, autopost: profile } as unknown as TiktokProfile };
						},
					},
				}
			: {}),
	};
}

/** Better Auth has no Instagram provider, and Instagram swaps the first token for a long-lived one. */
export function autopostGenericProviders(environment: Readonly<Record<string, string | undefined>> = process.env): GenericOAuthConfig[] {
	const config = autopostProviderConfiguration("instagram", environment);
	if (!config) return [];
	return [
		{
			providerId: "instagram",
			clientId: config.clientId,
			clientSecret: config.clientSecret,
			authorizationUrl: "https://www.instagram.com/oauth/authorize",
			tokenUrl: "https://api.instagram.com/oauth/access_token",
			scopes: ["instagram_business_basic", "instagram_business_content_publish"],
			pkce: false,
			disableSignUp: true,
			getToken: async ({ code, redirectURI }) => (await accounts()).exchangeInstagramCode(config, code, redirectURI),
			getUserInfo: async (tokens) => {
				const profile = await (await accounts()).readInstagramAccount(tokens);
				return profile && { id: profile.subject, ...linkedUser("instagram", profile), autopost: profile };
			},
		},
	];
}

/** Accepts a posting account only as the answer to a connection started on the Automations page, and a Discord person only from the settings. */
export async function admitAutopostAccount(provider: AutopostAccountProvider, source: { action?: string; oauth?: { profile?: Record<string, unknown> } }, state: { link?: { userId: string }; autopostConnectionIntent?: unknown; discordPerson?: unknown } | null): Promise<{ error: string; errorDescription: string } | { account: AutopostAccount } | { person: true }> {
	const person = provider === "discord" && state?.discordPerson === true;
	if (source.action !== "link-account" || !state?.link || (!person && typeof state.autopostConnectionIntent !== "string")) return { error: "autopost_link_only", errorDescription: "This account can only be connected on the Automations page." };
	// Runs only where the account is saved, so production still answers for previews.
	const { autopostProvidersFor } = await import("./autopost-access");
	if (!(await autopostProvidersFor(state.link.userId))[provider]) return { error: "autopost_unavailable", errorDescription: "This connection is not available yet." };
	const profile = source.oauth?.profile?.autopost as AutopostProfile | undefined;
	if (person && profile && "person" in profile) return { person: true };
	if (person || !profile || !("account" in profile)) return { error: profile && "error" in profile ? profile.error : "unable_to_get_user_info", errorDescription: "The account could not be connected." };
	return { account: profile.account };
}
