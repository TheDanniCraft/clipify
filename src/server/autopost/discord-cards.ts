import "server-only";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, InteractionResponseType, MessageFlags, SeparatorSpacingSize, escapeMarkdown, type APIInteractionResponse } from "discord.js";
import { creatorPageUrl } from "@lib/creatorPage";
import { DISCORD_ACCENT, escapeDiscordText } from "./discord";
import type { DiscordCreator } from "./discord-creators";

export type CardClip = { id: string; title: string; url?: string; creator_name?: string; view_count?: number; thumbnail_url?: string };

export const textCard = (text: string) => new ContainerBuilder().setAccentColor(DISCORD_ACCENT).addTextDisplayComponents((display) => display.setContent(text));

export const clipUrl = (clip: CardClip) => (clip.url?.startsWith("https://") ? clip.url : `https://clips.twitch.tv/${encodeURIComponent(clip.id)}`);
export const shortText = (text: string, length: number) => Array.from(text).slice(0, length).join("");
/** Discord shows a link as raw text when its label contains an emoji or an address, so those are left out. */
const linkLabel = (title: string) =>
	shortText(
		title
			.replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu, "")
			.replace(/\w+:\/\//g, "")
			.replace(/\s+/g, " ")
			.trim(),
		100,
	) || "Twitch clip";
export const clipLink = (clip: CardClip) => `[${escapeDiscordText(linkLabel(clip.title))}](${clipUrl(clip)})`;
export const byViews = (a: CardClip, b: CardClip) => (b.view_count ?? 0) - (a.view_count ?? 0);

/** A numbered list of clips with previews and a link to the creator's page. */
export function clipListCard(input: { creator: DiscordCreator; heading: string; subheading?: string; intro?: string; clips: CardClip[]; empty?: string }) {
	const name = escapeMarkdown(input.creator.username);
	const container = textCard(`## ${input.heading}${input.subheading ? `\n-# ${input.subheading}` : ""}${input.intro ? `\n${input.intro}` : ""}`);
	if (!input.clips.length && input.empty) container.addTextDisplayComponents((display) => display.setContent(input.empty!));
	for (const [index, clip] of input.clips.entries()) {
		container.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
		const views = new Intl.NumberFormat("en-US").format(clip.view_count ?? 0);
		const text = `**${index + 1}. ${clipLink(clip)}**\n${views} views, clipped by ${escapeDiscordText(clip.creator_name || input.creator.username)}`;
		const thumbnail = clip.thumbnail_url?.startsWith("https://") ? clip.thumbnail_url : null;
		if (thumbnail) container.addSectionComponents((section) => section.addTextDisplayComponents((display) => display.setContent(text)).setThumbnailAccessory((accessory) => accessory.setURL(thumbnail).setDescription(shortText(clip.title, 100) || "Clip preview")));
		else container.addTextDisplayComponents((display) => display.setContent(text));
	}
	container.addTextDisplayComponents((display) => display.setContent(input.creator.publicPage ? `-# [All clips from ${name}](${creatorPageUrl(input.creator.username)}) on Clipify` : "-# [Clipify](https://clipify.us) shows the best clips of every stream"));
	return container;
}

export function liveCard(creator: DiscordCreator) {
	return textCard(`## ${escapeMarkdown(creator.username)} is live on Twitch`).addActionRowComponents((row) =>
		row.setComponents(
			new ButtonBuilder()
				.setStyle(ButtonStyle.Link)
				.setLabel("Watch live")
				.setURL(`https://www.twitch.tv/${encodeURIComponent(creator.username.toLowerCase())}`),
			...(creator.publicPage ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Best clips").setURL(creatorPageUrl(creator.username))] : []),
		),
	);
}

export const buttonRow = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().setComponents(buttons).toJSON();

export const linkButton = (label: string, url: string) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
export const bold = (name: string) => `**${escapeMarkdown(name)}**`;

/** Only the person who asked sees the answer, unless they chose to show it to everyone. */
export function answer(card: ContainerBuilder, options: { everyone?: boolean; row?: ReturnType<typeof buttonRow> } = {}): APIInteractionResponse {
	return {
		type: InteractionResponseType.ChannelMessageWithSource,
		data: { flags: options.everyone ? MessageFlags.IsComponentsV2 : MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, components: [card.toJSON(), ...(options.row ? [options.row] : [])], allowed_mentions: { parse: [] } },
	};
}
export const reply = (text: string) => answer(textCard(text));

/** Replaces the message whose button was pressed. */
export function update(card: ContainerBuilder): APIInteractionResponse {
	return { type: InteractionResponseType.UpdateMessage, data: { flags: MessageFlags.IsComponentsV2, components: [card.toJSON()], allowed_mentions: { parse: [] } } };
}
