import type { DiscordProfile, TiktokProfile } from "better-auth/social-providers";
import { placeholderEmail } from "./placeholder-email";

/**
 * Accounts Clipify will post to. Providers only return to registered addresses, so production answers
 * them for every preview and hands the result back. They never sign anyone in.
 */
export const autopostAccountProviders = ["discord", "tiktok"] as const;
export type AutopostAccountProvider = (typeof autopostAccountProviders)[number];

export function isAutopostAccountProvider(providerId: unknown): providerId is AutopostAccountProvider {
	return autopostAccountProviders.some((provider) => provider === providerId);
}

const variables = { discord: ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"], tiktok: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"] } as const;

function configuration(provider: AutopostAccountProvider, environment: Readonly<Record<string, string | undefined>>) {
	const [id, secret] = variables[provider];
	const clientId = environment[id]?.trim();
	const clientSecret = environment[secret]?.trim();
	return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** What a provider callback tells Clipify about the account it may post to. */
export type AutopostAccount = { externalId: string; name: string };
export type AutopostProfile = { subject: string; account: AutopostAccount } | { subject: string; error: string };

function linkedUser(provider: AutopostAccountProvider, profile: AutopostProfile) {
	// These providers share no email, and Better Auth's preview proxy refuses a callback without one.
	return { name: "account" in profile ? profile.account.name : "", email: placeholderEmail(profile.subject, provider), emailVerified: false };
}

const accounts = () => import("@/server/autopost/provider-accounts");

/** Better Auth's own Discord and TikTok providers, limited to linking. */
export function autopostSocialProviders(environment: Readonly<Record<string, string | undefined>> = process.env) {
	const discord = configuration("discord", environment);
	const tiktok = configuration("tiktok", environment);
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
