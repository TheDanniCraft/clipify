import "server-only";
import { z } from "zod";
import type { AutopostProfile } from "@/auth/autopost-providers";

type Tokens = { accessToken?: string; scopes?: string[]; raw?: Record<string, unknown> };
const shortName = (value: string) => Array.from(value).slice(0, 120).join("");

async function readJson(url: string, init: RequestInit) {
	const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(20000) });
	return response.ok ? ((await response.json()) as unknown) : null;
}
const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

const guildSchema = z.object({ id: z.string().regex(/^\d{5,30}$/), name: z.string().max(200) });
/** Discord names the server the bot was added to in the token response. */
export async function readDiscordInstall(tokens: Tokens): Promise<AutopostProfile | null> {
	if (!tokens.accessToken) return null;
	const user = z.object({ id: z.string().regex(/^\d{5,30}$/) }).safeParse(await readJson("https://discord.com/api/v10/users/@me", bearer(tokens.accessToken)));
	if (!user.success) return null;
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
