import "server-only";
import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { ContainerBuilder, ApplicationCommandType, InteractionResponseType, InteractionType, MessageFlags, SeparatorSpacingSize, escapeMarkdown, type APIInteractionResponse } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { db } from "@/db/client";
import { account as authAccountTable } from "@/db/auth-schema";
import { autopostAutomationsTable, autopostConnectionsTable, autopostPostsTable, usersTable } from "@/db/schema";
import { creatorNotSuspended } from "./accounts";
import { readStreamClips } from "./runs";
import { CLIPS_PERIODS, MESSAGE_CLIPS_COMMAND, USER_CLIPS_COMMAND } from "./discord-commands";
import { DISCORD_ACCENT, escapeDiscordText } from "./discord";

const optionSchema = z.object({ name: z.string(), value: z.unknown() });
const interactionSchema = z.object({
	type: z.number(),
	guild_id: z.string().optional(),
	data: z
		.object({
			name: z.string(),
			type: z.number().optional(),
			options: z.array(optionSchema).optional(),
			target_id: z.string().optional(),
			resolved: z.object({ users: z.record(z.string(), z.object({ username: z.string() })).optional(), messages: z.record(z.string(), z.object({ content: z.unknown(), embeds: z.unknown(), components: z.unknown(), message_snapshots: z.unknown() }).partial()).optional() }).optional(),
		})
		.optional(),
});

/** Only the person who asked sees an answer, so commands never fill a channel. */
const ANSWER_FLAGS = MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral;

const reply = (text: string): APIInteractionResponse => ({
	type: InteractionResponseType.ChannelMessageWithSource,
	data: {
		flags: ANSWER_FLAGS,
		components: [
			new ContainerBuilder()
				.setAccentColor(DISCORD_ACCENT)
				.addTextDisplayComponents((display) => display.setContent(text))
				.toJSON(),
		],
		allowed_mentions: { parse: [] },
	},
});

/** Creators whose Clipify connection added the bot to this server. */
async function serverCreators(guildId: string | undefined) {
	if (!guildId) return [];
	return db
		.select({ id: usersTable.id, username: usersTable.username })
		.from(autopostConnectionsTable)
		.innerJoin(usersTable, eq(usersTable.id, autopostConnectionsTable.ownerId))
		.where(and(eq(autopostConnectionsTable.provider, "discord"), eq(autopostConnectionsTable.externalId, guildId), eq(usersTable.disabled, false), creatorNotSuspended(usersTable.id)));
}

/** Only creators who share clips through Clipify can be looked up: their own server, or autopost turned on. */
async function findCreator(name: string, guildCreators: { id: string; username: string }[]) {
	const own = guildCreators.find((creator) => creator.username.toLowerCase() === name.toLowerCase());
	if (own) return own;
	const [creator] = await db
		.select({ id: usersTable.id, username: usersTable.username })
		.from(usersTable)
		.innerJoin(autopostAutomationsTable, eq(autopostAutomationsTable.creatorId, usersTable.id))
		.where(and(sql`lower(${usersTable.username}) = ${name.toLowerCase()}`, eq(usersTable.disabled, false), eq(autopostAutomationsTable.enabled, true), creatorNotSuspended(usersTable.id)))
		.limit(1);
	return creator ?? null;
}

type ClipsPeriod = keyof typeof CLIPS_PERIODS;
type Creator = { id: string; username: string };
type Interaction = z.infer<typeof interactionSchema>;

async function clipsCommand(interaction: Interaction, now: Date): Promise<APIInteractionResponse> {
	const options = new Map((interaction.data?.options ?? []).map((option) => [option.name, typeof option.value === "string" ? option.value : null]));
	const streamer = options.get("streamer")?.trim().replace(/^@/, "") ?? null;
	const period = options.get("period");
	const guildCreators = await serverCreators(interaction.guild_id);
	let creator: { id: string; username: string } | null = null;
	if (streamer) {
		if (!/^[a-zA-Z0-9_]{3,25}$/.test(streamer)) return reply("That is not a valid Twitch name.");
		creator = await findCreator(streamer, guildCreators);
		if (!creator) return reply(`**${escapeMarkdown(streamer)}** does not share clips through Clipify yet.`);
	} else if (guildCreators.length === 1) creator = guildCreators[0];
	else return reply(guildCreators.length ? "Several streamers use Clipify in this server. Add `streamer` to pick one." : "Add `streamer` with a Twitch name to see their clips.");

	return topClips(creator, now, period && period in CLIPS_PERIODS ? (period as ClipsPeriod) : null);
}

/** Clips of the person who connected this server, or of the streamer with the same name. Who runs which channel stays inside their own server. */
async function userClips(interaction: Interaction, now: Date) {
	const target = interaction.data?.target_id ?? "";
	const username = interaction.data?.resolved?.users?.[target]?.username;
	if (!username) return null;
	const connected = interaction.guild_id
		? await db
				.select({ id: usersTable.id, username: usersTable.username })
				.from(autopostConnectionsTable)
				.innerJoin(authAccountTable, eq(authAccountTable.id, autopostConnectionsTable.authAccountId))
				.innerJoin(usersTable, eq(usersTable.id, autopostConnectionsTable.ownerId))
				.where(and(eq(autopostConnectionsTable.provider, "discord"), eq(authAccountTable.accountId, `${interaction.guild_id}-${target}`), eq(usersTable.disabled, false), creatorNotSuspended(usersTable.id)))
		: [];
	const creator = connected.length === 1 ? connected[0] : await findCreator(username, connected);
	return creator ? topClips(creator, now) : reply(`**${escapeMarkdown(username)}** does not share clips through Clipify yet. Try \`/clips\` with their Twitch name.`);
}

/** Clips of the streamer a message links to: one of Clipify's own posts, or any Twitch link. */
async function messageClips(interaction: Interaction, now: Date) {
	const message = interaction.data?.resolved?.messages?.[interaction.data.target_id ?? ""];
	if (!message) return null;
	const text = JSON.stringify([message.content, message.embeds, message.components, message.message_snapshots]);
	const slugs = [...text.matchAll(/(?:clips\.twitch\.tv\/|twitch\.tv\/\w+\/clip\/)([\w-]{1,100})/gi)].map((match) => match[1]);
	if (slugs.length) {
		const [creator] = await db
			.select({ id: usersTable.id, username: usersTable.username })
			.from(autopostPostsTable)
			.innerJoin(usersTable, eq(usersTable.id, autopostPostsTable.creatorId))
			.where(and(inArray(autopostPostsTable.clipId, slugs.slice(0, 5)), eq(usersTable.disabled, false), creatorNotSuspended(usersTable.id)))
			.limit(1);
		if (creator) return topClips(creator, now);
	}
	const channels = [...new Set([...text.matchAll(/(?<![\w-]\.)(?:www\.|m\.)?twitch\.tv\/(\w{3,25})/gi)].map((match) => match[1].toLowerCase()))];
	for (const channel of channels.slice(0, 3)) {
		const creator = await findCreator(channel, []);
		if (creator) return topClips(creator, now);
	}
	return reply(slugs.length || channels.length ? "This streamer does not share clips through Clipify yet." : "This message has no Twitch link.");
}

/** Without a chosen period, a quiet week falls back to the last 30 days and then to every clip. */
async function topClips(creator: Creator, now: Date, period: ClipsPeriod | null = null): Promise<APIInteractionResponse> {
	const since = (days: ClipsPeriod) => now.getTime() - Number(days) * 86_400_000;
	const stored = await readStreamClips(creator.id, new Date(period ? since(period) : 0), now);
	const within = (days: ClipsPeriod) => stored.filter((clip) => Date.parse(clip.created_at) >= since(days));
	const shown = period ?? (["7", "30"] as const).find((days) => within(days).length);
	const label = shown ? CLIPS_PERIODS[shown] : "all time";
	const clips = (shown ? within(shown) : stored).sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0)).slice(0, 5);
	const name = escapeMarkdown(creator.username);
	const container = new ContainerBuilder().setAccentColor(DISCORD_ACCENT).addTextDisplayComponents((display) => display.setContent(`## Top clips from ${name}\n-# ${label}`));
	if (!clips.length) container.addTextDisplayComponents((display) => display.setContent(period ? `No clips from ${label} yet.` : "No clips yet."));
	for (const [index, clip] of clips.entries()) {
		container.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
		const views = new Intl.NumberFormat("en-US").format(clip.view_count ?? 0);
		const text = `**${index + 1}. [${escapeDiscordText(Array.from(clip.title).slice(0, 100).join(""))}](${clip.url})**\n${views} views, clipped by ${escapeDiscordText(clip.creator_name || creator.username)}`;
		const thumbnail = "thumbnail_url" in clip && typeof clip.thumbnail_url === "string" && clip.thumbnail_url.startsWith("https://") ? clip.thumbnail_url : null;
		if (thumbnail) container.addSectionComponents((section) => section.addTextDisplayComponents((display) => display.setContent(text)).setThumbnailAccessory((accessory) => accessory.setURL(thumbnail).setDescription(Array.from(clip.title).slice(0, 100).join(""))));
		else container.addTextDisplayComponents((display) => display.setContent(text));
	}
	container.addTextDisplayComponents((display) => display.setContent(`-# [Clipify](https://clipify.us) posts the best clips after every stream`));
	return { type: InteractionResponseType.ChannelMessageWithSource, data: { flags: ANSWER_FLAGS, components: [container.toJSON()], allowed_mentions: { parse: [] } } };
}

export async function handleDiscordInteraction(raw: unknown, now = new Date()): Promise<APIInteractionResponse | null> {
	const interaction = interactionSchema.safeParse(raw);
	if (!interaction.success || interaction.data.type !== InteractionType.ApplicationCommand) return null;
	const { name, type = ApplicationCommandType.ChatInput } = interaction.data.data ?? {};
	if (type === ApplicationCommandType.ChatInput && name === "clips") return clipsCommand(interaction.data, now);
	if (type === ApplicationCommandType.User && name === USER_CLIPS_COMMAND) return userClips(interaction.data, now);
	if (type === ApplicationCommandType.Message && name === MESSAGE_CLIPS_COMMAND) return messageClips(interaction.data, now);
	return reply("This command is not available anymore.");
}

export async function answerDiscordInteraction(raw: unknown) {
	try {
		return await handleDiscordInteraction(raw);
	} catch (error) {
		captureUnexpectedError(error, "discord-bot", "handle-command");
		return reply("Something went wrong. Try again in a moment.");
	}
}
