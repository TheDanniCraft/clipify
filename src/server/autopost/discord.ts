import "server-only";
import { ButtonBuilder, ButtonStyle, ChannelType, ContainerBuilder, DiscordAPIError, TextDisplayBuilder, MessageFlags, OAuth2Scopes, PermissionFlagsBits, REST, RESTJSONErrorCodes, Routes, escapeMarkdown, type APIChannel, type APIGuildMember, type APIMessage, type APIRole, type ResponseLike } from "discord.js";
import { discordCommands } from "./discord-commands";
import { syncDiscordEmojis } from "./discord-emojis";
import { chosenPreview, previewCommand, previewName } from "./discord-preview";
import { discordPostSchema, splitRoleMentions, type DiscordStyle } from "@lib/autopost";
import { AutopostError } from "./render";
import { autopostProviderConfiguration } from "@/auth/autopost-providers";

declare global {
	/** The preview that answers for the shared test bot. Undefined until Discord was asked. */
	var __discordPreview: string | undefined;
	/** Command IDs by name, for commands people can click in a message. */
	var __discordCommandIds: Map<string, string> | undefined;
}

/** Twitch purple, the accent of every Clipify message. */
export const DISCORD_ACCENT = 0x9146ff;
/** Discord's upload limit in servers without boosts. */
export const DISCORD_UPLOAD_LIMIT = 20 * 1024 * 1024;

function botRest(timeout = 30000, retries?: number) {
	const config = autopostProviderConfiguration("discord");
	if (!config?.botToken) throw new AutopostError("discord_unavailable", false);
	return { rest: discordRest(timeout, retries).setToken(config.botToken), config };
}

/** Requests go through global fetch, so they share the server's network policy and test isolation. */
function discordRest(timeout: number, retries = 3) {
	return new REST({ version: "10", timeout, retries, makeRequest: (url, init) => fetch(url, init as RequestInit) as Promise<ResponseLike> });
}

/** Lets a person add the slash commands to their own Discord account and use them in any chat. */
export function discordUserInstallUrl() {
	const config = autopostProviderConfiguration("discord");
	if (!config) return null;
	const url = new URL("https://discord.com/oauth2/authorize");
	url.search = new URLSearchParams({ client_id: config.clientId, integration_type: "1", scope: OAuth2Scopes.ApplicationsCommands }).toString();
	return url.toString();
}

/**
 * Publishes the slash commands for server and user installs. The overwrite is idempotent.
 * Previews share one bot: only the chosen one publishes its commands, so Discord shows what that preview can do. The first preview, or one chosen with "Set preview", claims the bot.
 */
export async function syncDiscordCommands({ claim = false } = {}) {
	const config = autopostProviderConfiguration("discord");
	if (!config?.botToken) return false;
	const rest = discordRest(30000).setToken(config.botToken);
	const route = Routes.applicationCommands(config.clientId);
	const own = previewName();
	const publish = async (body: unknown[]) => {
		const published = (await rest.put(route, { body })) as { id: string; name: string }[];
		globalThis.__discordCommandIds = new Map(published.map(({ id, name }) => [name, id]));
		void syncDiscordEmojis(rest, config.clientId);
	};
	if (!own) {
		await publish(discordCommands);
		return true;
	}
	const chosen = claim ? own : (chosenPreview(await rest.get(route)) ?? own);
	if (chosen === own) await publish([...discordCommands, previewCommand(own)]);
	globalThis.__discordPreview = chosen;
	return chosen === own;
}

/** Viewers write clip titles, so their text must not turn into formatting or into a link that hides its target. */
export function escapeDiscordText(text: string) {
	// Backslashes and brackets go together in one step; escaping backslashes again later would free the brackets.
	return escapeMarkdown(text.replace(/[\\[\]]/g, "\\$&"), { escape: false });
}

/** A Components V2 card for one clip: an optional role ping, title and caption, the video or its preview, and links to Twitch and the creator's Clipify page. */
export function clipMessageComponents(input: { title: string; caption: string; clipUrl: string; moreClipsUrl?: string | null; media: string | null; style: DiscordStyle }) {
	const text = [input.title ? `### ${escapeDiscordText(input.title)}` : null, input.caption ? escapeDiscordText(input.caption) : null].filter(Boolean).join("\n");
	const container = new ContainerBuilder().setAccentColor(Number.parseInt(input.style.color.slice(1), 16));
	if (text) container.addTextDisplayComponents((display) => display.setContent(Array.from(text).slice(0, 3800).join("")));
	if (input.media) container.addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(input.media!)));
	container.addActionRowComponents((row) =>
		row.setComponents(
			new ButtonBuilder()
				.setStyle(ButtonStyle.Link)
				.setLabel(input.style.buttonLabel || "Watch on Twitch")
				.setURL(input.clipUrl),
			...(input.moreClipsUrl && input.style.moreClips ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("More clips").setURL(input.moreClipsUrl)] : []),
		),
	);
	return [...(input.style.roleId ? [new TextDisplayBuilder().setContent(`<@&${input.style.roleId}>`).toJSON()] : []), container.toJSON()];
}

function discordError(error: unknown, signal?: AbortSignal): AutopostError {
	signal?.throwIfAborted();
	if (error instanceof AutopostError) return error;
	if (error instanceof DiscordAPIError) {
		if (error.status === 403 || error.status === 404) return new AutopostError("discord_channel_unavailable", false);
		if (error.status === 401) return new AutopostError("discord_unavailable", false);
		if (error.status === 413 || error.code === 40005) return new AutopostError("discord_file_too_large", false);
		return new AutopostError(error.status >= 500 ? "discord_unavailable" : "discord_rejected", error.status >= 500);
	}
	return new AutopostError("discord_unavailable");
}

const POST_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles];

/** Discord's own order: server roles first, then the channel's rules for everyone, for roles and for the bot. */
function canPostIn(channel: APIChannel, bot: { id: string; guildId: string; roleIds: string[]; base: bigint }) {
	if (bot.base & PermissionFlagsBits.Administrator) return true;
	const overwrites = ("permission_overwrites" in channel && channel.permission_overwrites) || [];
	let permissions = bot.base;
	for (const applied of [overwrites.filter(({ id }) => id === bot.guildId), overwrites.filter(({ id }) => id !== bot.guildId && bot.roleIds.includes(id)), overwrites.filter(({ id }) => id === bot.id)]) {
		for (const { deny } of applied) permissions &= ~BigInt(deny);
		for (const { allow } of applied) permissions |= BigInt(allow);
	}
	return POST_PERMISSIONS.every((permission) => (permissions & permission) === permission);
}

/** Null when Discord does not tell; posting itself then shows whether the bot may post. */
async function readBotPermissions(rest: REST, guildId: string, botId: string) {
	try {
		const [member, roles] = await Promise.all([rest.get(Routes.guildMember(guildId, botId)) as Promise<APIGuildMember>, rest.get(Routes.guildRoles(guildId)) as Promise<APIRole[]>]);
		const base = roles.filter((role) => role.id === guildId || member.roles.includes(role.id)).reduce((all, role) => all | BigInt(role.permissions), BigInt(0));
		return { id: botId, guildId, roleIds: member.roles, base };
	} catch {
		return null;
	}
}

/** Text and announcement channels in a server the bot was added to, and whether it may post there. */
export async function listDiscordChannels(guildId: string) {
	if (!/^\d{5,30}$/.test(guildId)) return null;
	try {
		const { rest, config } = botRest(10000);
		const [channels, bot] = await Promise.all([rest.get(Routes.guildChannels(guildId)) as Promise<APIChannel[]>, readBotPermissions(rest, guildId, config.clientId)]);
		return channels
			.filter((channel) => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
			.sort((a, b) => ("position" in a ? a.position : 0) - ("position" in b ? b.position : 0))
			.map((channel) => ({ id: channel.id, name: "name" in channel && channel.name ? channel.name : channel.id, postable: !bot || canPostIn(channel, bot) }));
	} catch {
		return null;
	}
}

/** Roles anyone may mention, so the bot needs no extra permission to ping them. */
export async function listDiscordRoles(guildId: string) {
	if (!/^\d{5,30}$/.test(guildId)) return [];
	try {
		const { rest } = botRest(10000);
		const roles = (await rest.get(Routes.guildRoles(guildId))) as APIRole[];
		return roles
			.filter((role) => role.mentionable && role.id !== guildId)
			.sort((a, b) => b.position - a.position)
			.map((role) => ({ id: role.id, name: role.name }));
	} catch {
		return [];
	}
}

/** Whether the bot may post in a channel of this server. Null when Discord does not tell in time. */
export async function canBotPostIn(guildId: string, channelId: string) {
	const timeout = new Promise<null>((resolve) => setTimeout(resolve, 1500, null));
	const channels = await Promise.race([listDiscordChannels(guildId), timeout]);
	return channels?.find(({ id }) => id === channelId)?.postable ?? null;
}

/** Posts a finished card without notifying anyone. The nonce keeps a repeated request from posting twice. */
export async function sendDiscordCard(channelId: string, card: ContainerBuilder, nonce: string) {
	const { rest } = botRest(15000, 1);
	try {
		await rest.post(Routes.channelMessages(channelId), { body: { flags: MessageFlags.IsComponentsV2, nonce, enforce_nonce: true, components: [card.toJSON()], allowed_mentions: { parse: [] } } });
	} catch (error) {
		if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownChannel) throw new AutopostError("discord_channel_gone", false);
		throw discordError(error);
	}
}

/** Sends a card as a direct message. False when the person does not accept messages from the bot. */
export async function sendDiscordMessageTo(discordUserId: string, card: ContainerBuilder, nonce: string) {
	try {
		const channel = (await botRest(15000, 1).rest.post(Routes.userChannels(), { body: { recipient_id: discordUserId } })) as { id: string };
		await sendDiscordCard(channel.id, card, nonce);
		return true;
	} catch (error) {
		const refused = discordError(error);
		if (refused.code === "discord_channel_unavailable" || refused.code === "discord_rejected" || refused.code === "discord_channel_gone") return false;
		throw refused;
	}
}

/** Adds the bot to any server, without a Clipify account. */
export function discordServerInstallUrl() {
	const config = autopostProviderConfiguration("discord");
	if (!config) return null;
	const url = new URL("https://discord.com/oauth2/authorize");
	url.search = new URLSearchParams({ client_id: config.clientId, scope: `${OAuth2Scopes.Bot} ${OAuth2Scopes.ApplicationsCommands}`, permissions: POST_PERMISSIONS.reduce((all, permission) => all | permission, BigInt(0)).toString() }).toString();
	return url.toString();
}

/** Posts the rendered clip, or its preview and link when Discord does not accept the file. */
export async function postDiscordClip(input: { nonce: string; guildId: string; channelId: string; title: string; caption: string; clipUrl: string; moreClipsUrl?: string | null; thumbnailUrl?: string | null; video: Uint8Array; style?: unknown; signal: AbortSignal }) {
	if (!/^\d{5,30}$/.test(input.channelId)) throw new AutopostError("discord_channel_missing", false);
	// An immediate retry is safe: the nonce makes Discord return the first message instead of posting again.
	const { rest } = botRest(120000, 1);
	const preview = input.thumbnailUrl?.startsWith("https://") ? input.thumbnailUrl : null;
	const parsed = discordPostSchema.safeParse(input.style ?? {});
	const style = parsed.success ? parsed.data : discordPostSchema.parse({});
	const pinged = [...new Set([style.roleId, ...(style.pingCaption ? splitRoleMentions(input.caption).map((part) => part.roleId) : [])].filter((id) => id !== null))].slice(0, 100);
	const send = async (upload: boolean) => {
		const components = clipMessageComponents({ style, title: input.title, caption: input.caption, clipUrl: input.clipUrl, moreClipsUrl: input.moreClipsUrl, media: upload ? "attachment://clip.mp4" : preview });
		const message = (await rest.post(Routes.channelMessages(input.channelId), {
			body: { flags: MessageFlags.IsComponentsV2, nonce: input.nonce, enforce_nonce: true, components, allowed_mentions: { parse: [], ...(pinged.length ? { roles: pinged } : {}) }, ...(upload ? { attachments: [{ id: 0, filename: "clip.mp4" }] } : {}) },
			files: upload ? [{ name: "clip.mp4", data: Buffer.from(input.video), contentType: "video/mp4" }] : undefined,
			signal: input.signal,
		})) as APIMessage;
		return { id: message.id, url: `https://discord.com/channels/${input.guildId}/${input.channelId}/${message.id}` };
	};
	try {
		if (input.video.length > DISCORD_UPLOAD_LIMIT) return await send(false);
		return await send(true).catch((error) => {
			if (error instanceof DiscordAPIError && (error.status === 413 || error.code === 40005)) return send(false);
			throw error;
		});
	} catch (error) {
		throw discordError(error, input.signal);
	}
}
