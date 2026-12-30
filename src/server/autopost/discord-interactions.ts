import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { ApplicationCommandType, ButtonBuilder, ButtonStyle, ChannelType, InteractionResponseType, InteractionType, MessageFlags, PermissionFlagsBits, PollLayoutType, escapeMarkdown, type APIInteractionResponse } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { db } from "@/db/client";
import { account as authAccountTable } from "@/db/auth-schema";
import { autopostConnectionsTable, autopostPostsTable, settingsTable, usersTable } from "@/db/schema";
import { readStreamClips } from "./runs";
import { canBotPostIn } from "./discord";
import { answer, bold, buttonRow, byViews, clipLink, clipListCard, reply, shortText, type CardClip } from "./discord-cards";
import { approvalsCommand, handleApprovalButton } from "./discord-approvals";
import { chooseOverlay, choosePlaylist, connectCommand, handleConnectButton, handleOverlayButton, managedNames, overlayCommand, saveToPlaylist, statsCommand } from "./discord-creator-tools";
import { CLIPS_PERIODS, MESSAGE_CLIPS_COMMAND, MESSAGE_PLAY_COMMAND, MESSAGE_SAVE_COMMAND, USER_CLIPS_COMMAND, USER_RANDOM_COMMAND } from "./discord-commands";
import { activeCreator, creatorFields, findCreator, findCreatorById, findFollowableCreator, serverCreators, suggestCreators, type DiscordCreator } from "./discord-creators";
import { helpCommand, helpPage } from "./discord-help";
import { MAX_FOLLOWS, followCreator, followedCreators, listFollows, unfollowCreator } from "./discord-follows";

const optionSchema = z.object({ name: z.string(), value: z.unknown(), focused: z.boolean().optional() });
const interactionSchema = z.object({
	type: z.number(),
	guild_id: z.string().optional(),
	channel_id: z.string().optional(),
	channel: z.object({ type: z.number() }).optional(),
	member: z.object({ permissions: z.string().regex(/^\d+$/), user: z.object({ id: z.string() }).optional() }).optional(),
	user: z.object({ id: z.string() }).optional(),
	data: z
		.object({
			name: z.string().optional(),
			custom_id: z.string().optional(),
			values: z.array(z.string()).optional(),
			type: z.number().optional(),
			options: z.array(optionSchema).optional(),
			target_id: z.string().optional(),
			resolved: z.object({ users: z.record(z.string(), z.object({ username: z.string() })).optional(), messages: z.record(z.string(), z.object({ content: z.unknown(), embeds: z.unknown(), components: z.unknown(), message_snapshots: z.unknown() }).partial()).optional() }).optional(),
		})
		.optional(),
});
type Interaction = z.infer<typeof interactionSchema>;
type ClipsPeriod = keyof typeof CLIPS_PERIODS;

const NAME = /^[a-zA-Z0-9_]{3,25}$/;
const CLIPS_SHOWN = 5;
const noClips = (name: string) => `${bold(name)} has no public clips on Clipify.`;

export { reply as discordReply };

const stringOption = (interaction: Interaction, name: string) => {
	const value = interaction.data?.options?.find((option) => option.name === name)?.value;
	return typeof value === "string" ? value : null;
};
const periodOption = (value: string | null | undefined): ClipsPeriod | null => (value && Object.hasOwn(CLIPS_PERIODS, value) ? (value as ClipsPeriod) : null);

/** The named streamer. Without a name, the only one this server belongs to or follows. */
async function chosenCreator(interaction: Interaction): Promise<DiscordCreator | APIInteractionResponse> {
	const streamer = stringOption(interaction, "streamer")?.trim().replace(/^@/, "");
	const own = await serverCreators(interaction.guild_id);
	if (streamer) {
		if (!NAME.test(streamer)) return reply("That is not a valid Twitch name.");
		return (await findCreator(streamer, own)) ?? reply(noClips(streamer));
	}
	if (own.length === 1) return own[0];
	const known = own.length || !interaction.guild_id ? own : await followedCreators(interaction.guild_id);
	if (known.length === 1) return known[0];
	return reply(known.length ? "This server has several streamers. Add `streamer` to pick one." : "Add `streamer` with a Twitch name to see their clips.");
}

const isResponse = (value: DiscordCreator | APIInteractionResponse): value is APIInteractionResponse => "type" in value;

/** Without a chosen period, a quiet week falls back to the last 30 days and then to every clip. */
async function readTopClips(creator: DiscordCreator, now: Date, period: ClipsPeriod | null) {
	const since = (days: ClipsPeriod) => now.getTime() - Number(days) * 86_400_000;
	const stored = await readStreamClips(creator.id, new Date(period ? since(period) : 0), now);
	const within = (days: ClipsPeriod) => stored.filter((clip) => Date.parse(clip.created_at) >= since(days));
	const shown = period ?? (["7", "30"] as const).find((days) => within(days).length);
	return { label: shown ? CLIPS_PERIODS[shown] : "all time", clips: (shown ? within(shown) : stored).sort(byViews).slice(0, CLIPS_SHOWN) };
}

async function topClips(creator: DiscordCreator, now: Date, period: ClipsPeriod | null = null, everyone = false) {
	const { label, clips } = await readTopClips(creator, now, period);
	const card = clipListCard({ creator, clips, heading: `Top clips from ${escapeMarkdown(creator.username)}`, subheading: label, empty: period ? `No clips from ${label} yet.` : "No clips yet." });
	if (everyone || !clips.length) return answer(card, { everyone });
	return answer(card, {
		row: buttonRow(
			new ButtonBuilder()
				.setStyle(ButtonStyle.Secondary)
				.setLabel("Show in this chat")
				.setCustomId(`share:${creator.id}:${period ?? "auto"}`),
		),
	});
}

/** Someone who may not write in a channel must not get around that with a button. */
function mayWrite(interaction: Interaction) {
	if (!interaction.guild_id) return true;
	const permissions = BigInt(interaction.member?.permissions ?? 0);
	const thread = [ChannelType.AnnouncementThread, ChannelType.PublicThread, ChannelType.PrivateThread].includes(interaction.channel?.type as number);
	const needed = thread ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
	return Boolean(permissions & (needed | PermissionFlagsBits.Administrator));
}

async function shareClips(interaction: Interaction, now: Date) {
	const [, id, period] = interaction.data?.custom_id?.match(/^share:([^:]{1,60}):(\w{1,4})$/) ?? [];
	if (!id) return reply("This button does not work anymore.");
	if (!mayWrite(interaction)) return reply("You cannot write in this channel.");
	const creator = await findCreatorById(id, await serverCreators(interaction.guild_id));
	return creator ? topClips(creator, now, periodOption(period), true) : reply("This streamer has no public clips on Clipify.");
}

const clipText = (creator: DiscordCreator, clip: CardClip) => ({ content: `A random clip from ${bold(creator.username)}: ${clipLink(clip)}`, allowed_mentions: { parse: [] } });

/** Plain text with the link, because Discord then plays the clip right in the chat. "Another clip" replaces it in the same message. */
async function randomClip(creator: DiscordCreator, now: Date, again = false): Promise<APIInteractionResponse> {
	const clips = await readStreamClips(creator.id, new Date(0), now);
	if (!clips.length) return reply(`${bold(creator.username)} has no clips yet.`);
	const clip = clips[randomInt(clips.length)];
	const button = (label: string, id: string) => new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel(label).setCustomId(id);
	const share = `clip:${creator.id}:${clip.id}`;
	const data = { ...clipText(creator, clip), components: [buttonRow(...(share.length <= 100 ? [button("Show in this chat", share)] : []), button("Another clip", `random:${creator.id}`))] };
	return again ? { type: InteractionResponseType.UpdateMessage, data } : { type: InteractionResponseType.ChannelMessageWithSource, data: { ...data, flags: MessageFlags.Ephemeral } };
}

/** The buttons under a random clip, or null when the button belongs to something else. */
async function randomClipButton(interaction: Interaction, now: Date): Promise<APIInteractionResponse | null> {
	const [, action, id, clipId] = interaction.data?.custom_id?.match(/^(clip|random):([^:]{1,60})(?::([\w-]{1,100}))?$/) ?? [];
	if (!id) return null;
	if (action === "clip" && !mayWrite(interaction)) return reply("You cannot write in this channel.");
	const creator = await findCreatorById(id, await serverCreators(interaction.guild_id));
	if (!creator) return reply("This streamer has no public clips on Clipify.");
	if (action === "random") return randomClip(creator, now, true);
	const clip = (await readStreamClips(creator.id, new Date(0), now)).find((entry) => entry.id === clipId);
	return clip ? { type: InteractionResponseType.ChannelMessageWithSource, data: clipText(creator, clip) } : reply("This clip is not available anymore.");
}

async function voteCommand(interaction: Interaction, creator: DiscordCreator, now: Date): Promise<APIInteractionResponse> {
	const period = periodOption(stringOption(interaction, "period")) ?? "7";
	const { label, clips } = await readTopClips(creator, now, period);
	if (clips.length < 2) return reply(`A vote needs at least two clips, and ${bold(creator.username)} has ${clips.length ? "only one" : "none"} from ${label}. Try a longer \`period\`.`);
	const hours = Number(interaction.data?.options?.find(({ name }) => name === "hours")?.value);
	return {
		type: InteractionResponseType.ChannelMessageWithSource,
		data: {
			content: clips.map((clip, index) => `**${index + 1}.** ${clipLink(clip)}`).join("\n"),
			poll: {
				question: { text: `Best clip from ${creator.username}?` },
				answers: clips.map((clip, index) => ({ poll_media: { text: shortText(`${index + 1}. ${clip.title}`, 55) } })),
				duration: Number.isInteger(hours) && hours >= 1 && hours <= 168 ? hours : 24,
				allow_multiselect: false,
				layout_type: PollLayoutType.Default,
			},
			allowed_mentions: { parse: [] },
		},
	};
}

async function followCommand(interaction: Interaction) {
	const guildId = interaction.guild_id;
	const channelId = stringOption(interaction, "channel") ?? interaction.channel_id;
	const streamer = stringOption(interaction, "streamer")?.trim().replace(/^@/, "") ?? "";
	if (!guildId || !channelId) return reply("This works only in a server.");
	if (!NAME.test(streamer)) return reply("That is not a valid Twitch name.");
	const [creator, postable] = await Promise.all([serverCreators(guildId).then((own) => findFollowableCreator(streamer, own)), canBotPostIn(guildId, channelId)]);
	if (!creator) return reply(`${bold(streamer)} has no public creator page on Clipify. Streamers get one for free at [clipify.us](https://clipify.us).`);
	if (postable === false) return reply(`Clipify may not post in <#${channelId}>. Allow it to view the channel, send messages, embed links and attach files there, then try again.`);
	const posts = stringOption(interaction, "posts") ?? "clips";
	const result = await followCreator(guildId, creator.id, { channelId, postClips: posts !== "live", postLive: posts !== "clips" });
	if (result === "limit") return reply(`A server can follow up to ${MAX_FOLLOWS} streamers. Use \`/unfollow\` to make room.`);
	return reply(`This server now follows ${bold(creator.username)}. ${describePosts(posts !== "live", posts !== "clips")} will appear in <#${channelId}>.`);
}

const describePosts = (clips: boolean, live: boolean) => (clips && live ? "The best clips after each stream and a message when a stream starts" : live ? "A message when a stream starts" : "The best clips after each stream");

async function unfollowCommand(interaction: Interaction) {
	const streamer = stringOption(interaction, "streamer")?.trim().replace(/^@/, "") ?? "";
	const name = interaction.guild_id ? await unfollowCreator(interaction.guild_id, streamer) : null;
	return reply(name ? `This server no longer follows ${bold(name)}.` : "This server does not follow that streamer.");
}

async function followingCommand(interaction: Interaction) {
	const followed = interaction.guild_id ? await listFollows(interaction.guild_id) : [];
	if (!followed.length) return reply("This server does not follow anyone yet. Use `/follow` to get a streamer's best clips after every stream.");
	return reply(`## Followed streamers\n${followed.map((follow) => `${bold(follow.username)} in <#${follow.channelId}>\n-# ${describePosts(follow.postClips, follow.postLive)}`).join("\n")}`);
}

/** The person who connected this server, or the streamer with the same name. Who runs which channel stays inside their own server. */
async function creatorOfUser(interaction: Interaction): Promise<DiscordCreator | APIInteractionResponse | null> {
	const target = interaction.data?.target_id ?? "";
	const username = interaction.data?.resolved?.users?.[target]?.username;
	if (!username) return null;
	const connected = interaction.guild_id
		? await db
				.select(creatorFields)
				.from(autopostConnectionsTable)
				.innerJoin(authAccountTable, eq(authAccountTable.id, autopostConnectionsTable.authAccountId))
				.innerJoin(usersTable, eq(usersTable.id, autopostConnectionsTable.ownerId))
				.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
				.where(and(eq(autopostConnectionsTable.provider, "discord"), eq(authAccountTable.accountId, `${interaction.guild_id}-${target}`), activeCreator))
		: [];
	if (connected.length === 1) return connected[0];
	return (await findCreator(username, connected)) ?? reply(`${noClips(username)} Try \`/clips\` with their Twitch name.`);
}

function messageLinks(interaction: Interaction) {
	const message = interaction.data?.resolved?.messages?.[interaction.data.target_id ?? ""];
	if (!message) return null;
	const text = JSON.stringify([message.content, message.embeds, message.components, message.message_snapshots]);
	const unique = (pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((match) => match[1]))];
	return { slugs: unique(/(?:clips\.twitch\.tv\/|twitch\.tv\/\w+\/clip\/)([\w-]{1,100})/gi).slice(0, 5), channels: unique(/(?<![\w-]\.)(?:www\.|m\.)?twitch\.tv\/(\w{3,25})/gi).slice(0, 3) };
}

/** Clips of the streamer a message links to: one of Clipify's own posts, or any Twitch link. */
async function messageClips(interaction: Interaction, now: Date) {
	const links = messageLinks(interaction);
	if (!links) return null;
	if (links.slugs.length) {
		const [creator] = await db
			.select(creatorFields)
			.from(autopostPostsTable)
			.innerJoin(usersTable, eq(usersTable.id, autopostPostsTable.creatorId))
			.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
			.where(and(inArray(autopostPostsTable.clipId, links.slugs), activeCreator))
			.limit(1);
		if (creator) return topClips(creator, now);
	}
	for (const channel of links.channels) {
		const creator = await findCreator(channel, []);
		if (creator) return topClips(creator, now);
	}
	return reply(links.slugs.length || links.channels.length ? "This streamer has no public clips on Clipify." : "This message has no Twitch link.");
}

/** The same as `!play` in the Twitch chat: a clip of the streamer who connected this server goes to their overlays. */
async function playOnStream(interaction: Interaction) {
	const slug = messageLinks(interaction)?.slugs[0];
	if (!slug) return reply("This message has no Twitch clip.");
	const own = await serverCreators(interaction.guild_id);
	if (!own.length) return reply("This works in the server of a streamer who connected it on the Clipify Automations page.");
	const [{ canUseChatCommands }, { handleClip }, { sendMessage }, { addVerifiedDiscordClipToModQueue }] = await Promise.all([import("@actions/commands"), import("@actions/twitch"), import("@actions/websocket"), import("@/server/clip-queue")]);
	for (const creator of own) {
		const clip = await handleClip(`https://clips.twitch.tv/${slug}`, creator.id);
		if ("errorCode" in clip) continue;
		if (!(await canUseChatCommands(creator.id))) return reply(`Playing clips on stream from Discord needs Clipify Pro for ${bold(creator.username)}.`);
		if (!(await addVerifiedDiscordClipToModQueue(creator.id, clip.id))) return reply("This clip is already waiting to be played.");
		await sendMessage("command", { name: "play", data: { clip } }, creator.id);
		return reply(`${clipLink(clip)} will play in the overlay of ${bold(creator.username)}.`);
	}
	return reply(`Only clips from ${own.map(({ username }) => bold(username)).join(" or ")} can be played here.`);
}

const userId = (interaction: Interaction) => interaction.member?.user?.id ?? interaction.user?.id;
const suggestions = (names: string[]): APIInteractionResponse => ({ type: InteractionResponseType.ApplicationCommandAutocompleteResult, data: { choices: names.slice(0, 25).map((name) => ({ name, value: name })) } });

/** Every button carries what it is for; who may use it is checked again on each press. */
async function button(interaction: Interaction, now: Date): Promise<APIInteractionResponse> {
	const id = interaction.data?.custom_id ?? "";
	const [scope, action = "", target = ""] = id.split(":");
	const user = userId(interaction);
	const value = interaction.data?.values?.[0];
	if (scope === "share") return shareClips(interaction, now);
	if (scope === "overlay") return handleOverlayButton(user, action, target);
	if (scope === "overlays" && value) return chooseOverlay(user, value);
	if (scope === "playlist" && value) return choosePlaylist(user, id.slice("playlist:".length), value);
	if (scope === "post") return handleApprovalButton(user, action, target);
	if (scope === "messages") return handleConnectButton(user, action === "on");
	return reply("This button does not work anymore.");
}

async function autocomplete(interaction: Interaction): Promise<APIInteractionResponse> {
	const focused = interaction.data?.options?.find((option) => option.focused);
	const typed = typeof focused?.value === "string" ? focused.value.trim().replace(/^@/, "") : "";
	if (focused?.name === "channel") return suggestions(await managedNames(userId(interaction), typed));
	const names = interaction.data?.name === "unfollow" ? (interaction.guild_id ? await listFollows(interaction.guild_id) : []).map(({ username }) => username).filter((name) => name.toLowerCase().startsWith(typed.toLowerCase())) : await suggestCreators(typed);
	return suggestions(names);
}

async function slashCommand(interaction: Interaction, now: Date) {
	switch (interaction.data?.name) {
		case "help":
			return helpCommand();
		case "follow":
			return followCommand(interaction);
		case "unfollow":
			return unfollowCommand(interaction);
		case "following":
			return followingCommand(interaction);
		case "connect":
			return connectCommand(userId(interaction));
		case "overlay":
			return overlayCommand(userId(interaction), stringOption(interaction, "channel"));
		case "stats":
			return statsCommand(userId(interaction), stringOption(interaction, "channel"), now);
		case "posts":
			return approvalsCommand(userId(interaction), stringOption(interaction, "channel"));
		case "clips":
		case "random":
		case "vote": {
			const creator = await chosenCreator(interaction);
			if (isResponse(creator)) return creator;
			if (interaction.data.name === "random") return randomClip(creator, now);
			if (interaction.data.name === "vote") return voteCommand(interaction, creator, now);
			return topClips(creator, now, periodOption(stringOption(interaction, "period")));
		}
		default:
			return reply("This command is not available anymore.");
	}
}

export async function handleDiscordInteraction(raw: unknown, now = new Date()): Promise<APIInteractionResponse | null> {
	const parsed = interactionSchema.safeParse(raw);
	if (!parsed.success) return null;
	const interaction = parsed.data;
	if (interaction.type === InteractionType.MessageComponent) return helpPage(interaction.data?.custom_id) ?? (await randomClipButton(interaction, now)) ?? button(interaction, now);
	if (interaction.type === InteractionType.ApplicationCommandAutocomplete) return autocomplete(interaction);
	if (interaction.type !== InteractionType.ApplicationCommand) return null;
	const { name, type = ApplicationCommandType.ChatInput } = interaction.data ?? {};
	if (type === ApplicationCommandType.ChatInput) return slashCommand(interaction, now);
	if (type === ApplicationCommandType.User && (name === USER_CLIPS_COMMAND || name === USER_RANDOM_COMMAND)) {
		const creator = await creatorOfUser(interaction);
		if (!creator || isResponse(creator)) return creator;
		return name === USER_RANDOM_COMMAND ? randomClip(creator, now) : topClips(creator, now);
	}
	if (type === ApplicationCommandType.Message && name === MESSAGE_CLIPS_COMMAND) return messageClips(interaction, now);
	if (type === ApplicationCommandType.Message && name === MESSAGE_PLAY_COMMAND) return playOnStream(interaction);
	if (type === ApplicationCommandType.Message && name === MESSAGE_SAVE_COMMAND) return saveToPlaylist(userId(interaction), messageLinks(interaction)?.slugs[0]);
	return reply("This command is not available anymore.");
}

export async function answerDiscordInteraction(raw: unknown) {
	try {
		return await handleDiscordInteraction(raw);
	} catch (error) {
		captureUnexpectedError(error, "discord-bot", "handle-command");
		// Suggestions cannot carry a message.
		if ((raw as { type?: unknown })?.type === InteractionType.ApplicationCommandAutocomplete) return { type: InteractionResponseType.ApplicationCommandAutocompleteResult, data: { choices: [] } } satisfies APIInteractionResponse;
		return reply("Something went wrong. Try again in a moment.");
	}
}
