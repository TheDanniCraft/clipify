import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { ContainerBuilder, InteractionResponseType, InteractionType, MessageFlags, SeparatorSpacingSize, escapeMarkdown, type APIInteractionResponse } from "discord.js";
import { db } from "@/db/client";
import { autopostAutomationsTable, autopostConnectionsTable, usersTable } from "@/db/schema";
import { creatorNotSuspended } from "./accounts";
import { readStreamClips } from "./runs";
import { CLIPS_PERIODS } from "./discord-commands";
import { DISCORD_ACCENT, escapeDiscordText } from "./discord";

const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** Discord signs every interaction; anything that fails the check must be answered with 401. */
export function verifyDiscordSignature(publicKeyHex: string, signatureHex: string | null, timestamp: string | null, body: string) {
	if (!signatureHex || !timestamp || !/^[a-f0-9]{128}$/i.test(signatureHex) || !/^[a-f0-9]{64}$/i.test(publicKeyHex)) return false;
	try {
		const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(publicKeyHex, "hex")]), format: "der", type: "spki" });
		return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signatureHex, "hex"));
	} catch {
		return false;
	}
}

const optionSchema = z.object({ name: z.string(), value: z.unknown() });
const interactionSchema = z.object({
	type: z.number(),
	guild_id: z.string().optional(),
	data: z.object({ name: z.string(), options: z.array(optionSchema).optional() }).optional(),
});

const reply = (text: string, ephemeral = true): APIInteractionResponse => ({
	type: InteractionResponseType.ChannelMessageWithSource,
	data: {
		flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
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

async function clipsCommand(interaction: z.infer<typeof interactionSchema>, now: Date): Promise<APIInteractionResponse> {
	const options = new Map((interaction.data?.options ?? []).map((option) => [option.name, typeof option.value === "string" ? option.value : null]));
	const streamer = options.get("streamer")?.trim().replace(/^@/, "") ?? null;
	const period = (options.get("period") ?? "7") as keyof typeof CLIPS_PERIODS;
	const days = CLIPS_PERIODS[period] ? Number(period) : 7;
	const guildCreators = await serverCreators(interaction.guild_id);
	let creator: { id: string; username: string } | null = null;
	if (streamer) {
		if (!/^[a-zA-Z0-9_]{3,25}$/.test(streamer)) return reply("That is not a valid Twitch name.");
		creator = await findCreator(streamer, guildCreators);
		if (!creator) return reply(`**${escapeMarkdown(streamer)}** does not share clips through Clipify yet.`);
	} else if (guildCreators.length === 1) creator = guildCreators[0];
	else return reply(guildCreators.length ? "Several streamers use Clipify in this server. Add `streamer` to pick one." : "Add `streamer` with a Twitch name to see their clips.");

	const clips = (await readStreamClips(creator.id, new Date(now.getTime() - days * 86_400_000), now)).sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0)).slice(0, 5);
	const name = escapeMarkdown(creator.username);
	const container = new ContainerBuilder().setAccentColor(DISCORD_ACCENT).addTextDisplayComponents((display) => display.setContent(`## Top clips from ${name}\n-# ${CLIPS_PERIODS[String(days) as keyof typeof CLIPS_PERIODS]}`));
	if (!clips.length) container.addTextDisplayComponents((display) => display.setContent(`No clips from ${CLIPS_PERIODS[String(days) as keyof typeof CLIPS_PERIODS]} yet.`));
	for (const [index, clip] of clips.entries()) {
		container.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
		const views = new Intl.NumberFormat("en-US").format(clip.view_count ?? 0);
		const text = `**${index + 1}. [${escapeDiscordText(Array.from(clip.title).slice(0, 100).join(""))}](${clip.url})**\n${views} views, clipped by ${escapeDiscordText(clip.creator_name || creator.username)}`;
		const thumbnail = "thumbnail_url" in clip && typeof clip.thumbnail_url === "string" && clip.thumbnail_url.startsWith("https://") ? clip.thumbnail_url : null;
		if (thumbnail) container.addSectionComponents((section) => section.addTextDisplayComponents((display) => display.setContent(text)).setThumbnailAccessory((accessory) => accessory.setURL(thumbnail).setDescription(Array.from(clip.title).slice(0, 100).join(""))));
		else container.addTextDisplayComponents((display) => display.setContent(text));
	}
	container.addTextDisplayComponents((display) => display.setContent(`-# [Clipify](https://clipify.us) posts the best clips after every stream`));
	return { type: InteractionResponseType.ChannelMessageWithSource, data: { flags: MessageFlags.IsComponentsV2, components: [container.toJSON()], allowed_mentions: { parse: [] } } };
}

export async function handleDiscordInteraction(raw: unknown, now = new Date()): Promise<APIInteractionResponse | null> {
	const interaction = interactionSchema.safeParse(raw);
	if (!interaction.success) return null;
	if (interaction.data.type === InteractionType.Ping) return { type: InteractionResponseType.Pong };
	if (interaction.data.type !== InteractionType.ApplicationCommand) return null;
	if (interaction.data.data?.name === "clips") return clipsCommand(interaction.data, now);
	return reply("This command is not available anymore.");
}
