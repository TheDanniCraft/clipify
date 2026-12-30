import "server-only";
import { ButtonBuilder, ButtonStyle, ContainerBuilder, InteractionResponseType, MessageFlags, SeparatorSpacingSize, type TextDisplayBuilder, type APIInteractionResponse } from "discord.js";
import { resolveBaseUrl } from "@lib/baseUrl";
import { DISCORD_ACCENT, discordServerInstallUrl } from "./discord";
import { MESSAGE_CLIPS_COMMAND, MESSAGE_PLAY_COMMAND, MESSAGE_SAVE_COMMAND, USER_CLIPS_COMMAND, USER_RANDOM_COMMAND } from "./discord-commands";
import { buttonEmoji, emoji, type BotEmoji } from "./discord-emojis";

type Entry = { icon: BotEmoji; text: string } & ({ command: string } | { menu: string });
type Page = { label: string; icon: BotEmoji; title: string; intro: string; entries: Entry[] };

const PAGES: Record<string, Page> = {
	clips: {
		label: "Clips",
		icon: "clips",
		title: "Watch and share clips",
		intro: "Leave the name empty to get the streamer of this server.",
		entries: [
			{ icon: "clips", command: "clips", text: "The most watched clips of a day, week or month" },
			{ icon: "random", command: "random", text: "A surprise clip for the whole channel" },
			{ icon: "vote", command: "vote", text: "A poll that finds the best clip" },
		],
	},
	follow: {
		label: "Follow",
		icon: "follow",
		title: "Follow your favorite streamers",
		intro: "For people who manage the server.",
		entries: [
			{ icon: "follow", command: "follow", text: "The best clips after every stream, or a message when it starts" },
			{ icon: "following", command: "following", text: "Everyone this server follows" },
			{ icon: "unfollow", command: "unfollow", text: "Stop the posts about a streamer" },
		],
	},
	creators: {
		label: "For streamers",
		icon: "creators",
		title: "Run your channel from Discord",
		intro: "For streamers with Clipify and their teams.",
		entries: [
			{ icon: "connect", command: "connect", text: "Link your Clipify account, once" },
			{ icon: "overlay", command: "overlay", text: "Pause, skip, volume and queue of your overlay" },
			{ icon: "posts", command: "posts", text: "Clips that wait for your approval" },
			{ icon: "stats", command: "stats", text: "How your clips are doing" },
		],
	},
	menus: {
		label: "Context menu",
		icon: "menu",
		title: "Use the context menu",
		intro: "Right-click, or press and hold on a phone, then choose Apps.",
		entries: [
			{ icon: "person", menu: `${USER_CLIPS_COMMAND} or ${USER_RANDOM_COMMAND}`, text: "On a person who streams" },
			{ icon: "message", menu: MESSAGE_CLIPS_COMMAND, text: "On a message with a Twitch link" },
			{ icon: "play", menu: MESSAGE_PLAY_COMMAND, text: "On a clip, to show it in the streamer's overlay" },
			{ icon: "save", menu: MESSAGE_SAVE_COMMAND, text: "On a clip, to add it to one of your playlists" },
		],
	},
};

/** A command people can click to put it into their message box. Discord needs its ID for that. */
function mention(name: string) {
	const id = globalThis.__discordCommandIds?.get(name);
	return id ? `</${name}:${id}>` : `\`/${name}\``;
}

/** Discord loads the banner itself, so it is left out where Discord cannot reach the app. */
function bannerUrl() {
	const url = new URL("/discord/help.png", resolveBaseUrl());
	return url.protocol === "https:" ? url.toString() : null;
}

function helpCard(chosen: string) {
	const page = PAGES[chosen];
	const banner = bannerUrl();
	const install = discordServerInstallUrl();
	const card = new ContainerBuilder().setAccentColor(DISCORD_ACCENT);
	if (banner) card.addMediaGalleryComponents((gallery) => gallery.addItems((item) => item.setURL(banner).setDescription("Clipify: Twitch highlights, right in Discord")));
	card.addTextDisplayComponents((display) => display.setContent(`## ${page.title}\n-# ${page.intro}`));
	card.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
	card.addTextDisplayComponents(...page.entries.map((entry) => (display: TextDisplayBuilder) => display.setContent(`${emoji(entry.icon)} ${"command" in entry ? mention(entry.command) : `**${entry.menu}**`}\n${entry.text}`)));
	card.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
	card.addActionRowComponents((row) =>
		row.setComponents(
			Object.entries(PAGES).map(([id, { label, icon }]) =>
				new ButtonBuilder()
					.setCustomId(`help:${id}`)
					.setLabel(label)
					.setEmoji(buttonEmoji(icon))
					.setStyle(id === chosen ? ButtonStyle.Primary : ButtonStyle.Secondary),
			),
		),
	);
	const link = (label: string, url: string) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
	card.addActionRowComponents((row) => row.setComponents(...(install ? [link("Add to a server", install)] : []), link("Clipify for streamers", "https://clipify.us")));
	return card.toJSON();
}

export const helpCommand = (): APIInteractionResponse => ({
	type: InteractionResponseType.ChannelMessageWithSource,
	data: { flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, components: [helpCard("clips")] },
});

/** Turns to another page of the help, or null when the button belongs to something else. */
export function helpPage(customId: string | undefined): APIInteractionResponse | null {
	const page = customId?.startsWith("help:") ? customId.slice(5) : "";
	return Object.hasOwn(PAGES, page) ? { type: InteractionResponseType.UpdateMessage, data: { flags: MessageFlags.IsComponentsV2, components: [helpCard(page)] } } : null;
}
