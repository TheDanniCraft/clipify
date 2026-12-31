import "server-only";
import { z } from "zod";
import type { AutopostProfile } from "@/auth/autopost-providers";
import { providerFetch, readProviderJson } from "./http";

type Tokens = { accessToken?: string; scopes?: string[]; raw?: Record<string, unknown> };
const shortName = (value: string) => Array.from(value).slice(0, 120).join("");
const timeout = () => AbortSignal.timeout(20000);

async function readJson(url: string | URL, init: RequestInit = {}) {
	const signal = timeout();
	const response = await providerFetch(url, { ...init, signal });
	const body = await readProviderJson(response, signal);
	return response.ok ? body : null;
}
const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

const guildSchema = z.object({ id: z.string().regex(/^\d{5,30}$/), name: z.string().max(200) });
/** Discord names the server the bot was added to in the token response. */
export async function readDiscordInstall(tokens: Tokens): Promise<AutopostProfile | null> {
	if (!tokens.accessToken) return null;
	const user = z.object({ id: z.string().regex(/^\d{5,30}$/) }).safeParse(await readJson("https://discord.com/api/v10/users/@me", bearer(tokens.accessToken)));
	if (!user.success) return null;
	// Without the bot the person only proved who they are, to use the creator commands.
	if (typeof tokens.raw?.scope === "string" && !tokens.raw.scope.split(" ").includes("bot")) return { subject: user.data.id, person: true };
	const guild = guildSchema.safeParse(tokens.raw?.guild);
	if (!guild.success) return { subject: user.data.id, error: "discord_install_failed" };
	// One person can connect several servers, and one server can serve several creators.
	return { subject: `${guild.data.id}-${user.data.id}`, account: { externalId: guild.data.id, name: shortName(guild.data.name) } };
}

const tiktokUser = z.object({ data: z.object({ user: z.object({ open_id: z.string().min(1).max(128), display_name: z.string().max(200).optional() }) }) });
export async function readTikTokAccount(tokens: Tokens): Promise<AutopostProfile | null> {
	if (!tokens.accessToken) return null;
	const parsed = tiktokUser.safeParse(await readJson("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", bearer(tokens.accessToken)));
	if (!parsed.success) return null;
	const { open_id: subject, display_name: name } = parsed.data.data.user;
	// People can untick single permissions on TikTok's consent screen.
	if (!(tokens.scopes ?? []).join(",").split(",").includes("video.publish")) return { subject, error: "tiktok_scope_missing" };
	return { subject, account: { externalId: subject, name: shortName(name || "TikTok account") } };
}

const instagramToken = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });
function longLived(body: unknown) {
	const parsed = instagramToken.safeParse(body);
	return parsed.success ? { accessToken: parsed.data.access_token, accessTokenExpiresAt: new Date(Date.now() + parsed.data.expires_in * 1000) } : null;
}

export async function exchangeInstagramCode(config: { clientId: string; clientSecret: string }, code: string, redirectUri: string) {
	const body = await readJson("https://api.instagram.com/oauth/access_token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: "authorization_code", redirect_uri: redirectUri, code }),
	});
	const token = z.object({ access_token: z.string().min(1) });
	const short = z.union([token, z.object({ data: z.array(token).min(1) }).transform(({ data }) => data[0])]).safeParse(body);
	if (!short.success) throw new Error("INSTAGRAM_CODE_REJECTED");
	const url = new URL("https://graph.instagram.com/access_token");
	url.search = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: config.clientSecret, access_token: short.data.access_token }).toString();
	const tokens = longLived(await readJson(url));
	if (!tokens) throw new Error("INSTAGRAM_CODE_REJECTED");
	return { ...tokens, scopes: ["instagram_business_basic", "instagram_business_content_publish"] };
}

/** Instagram extends a long-lived token with the token itself, and only before it expires. */
export async function refreshInstagramToken(accessToken: string) {
	const url = new URL("https://graph.instagram.com/refresh_access_token");
	url.search = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: accessToken }).toString();
	return longLived(await readJson(url));
}

const instagramId = z.union([z.string(), z.number()]).transform(String);
const instagramUser = z.object({ id: instagramId, user_id: instagramId, username: z.string().max(119), account_type: z.string().optional() });
export async function readInstagramAccount(tokens: Tokens): Promise<AutopostProfile | null> {
	if (!tokens.accessToken) return null;
	const parsed = instagramUser.safeParse(await readJson("https://graph.instagram.com/v23.0/me?fields=id,user_id,username,account_type", bearer(tokens.accessToken)));
	if (!parsed.success) return null;
	// `user_id` is the account to post to. Meta names people by their ID for this app when they remove Clipify.
	const { id: subject, user_id: externalId, username, account_type: type } = parsed.data;
	if (type && !["BUSINESS", "MEDIA_CREATOR"].includes(type)) return { subject, error: "instagram_professional_required" };
	return { subject, account: { externalId, name: `@${username}` } };
}
