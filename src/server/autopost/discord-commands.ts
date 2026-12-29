import { ApplicationCommandType, ApplicationIntegrationType, ChannelType, ContextMenuCommandBuilder, InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

export const CLIPS_PERIODS = { "1": "the last 24 hours", "7": "the last 7 days", "30": "the last 30 days" } as const;

/** Right-click menus under "Apps": on a person and on a message. */
export const USER_CLIPS_COMMAND = "Show clips";
export const USER_RANDOM_COMMAND = "Random clip";
export const MESSAGE_CLIPS_COMMAND = "More clips from this streamer";
export const MESSAGE_PLAY_COMMAND = "Play on stream";
export const MESSAGE_SAVE_COMMAND = "Save to playlist";

const periods = [
	{ name: "Last 24 hours", value: "1" },
	{ name: "Last 7 days", value: "7" },
	{ name: "Last 30 days", value: "30" },
];

/** Available in servers that added Clipify and, after a user install, in every DM and group chat. */
function anywhere<T extends SlashCommandBuilder | ContextMenuCommandBuilder>(command: T) {
	command.setIntegrationTypes(ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall).setContexts(InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel);
	return command;
}

/** Only in servers with the bot. Discord enforces the permission, and server admins can hand a command to other roles under Integrations. */
function inServer<T extends SlashCommandBuilder | ContextMenuCommandBuilder>(command: T, permission: bigint) {
	command.setIntegrationTypes(ApplicationIntegrationType.GuildInstall).setContexts(InteractionContextType.Guild).setDefaultMemberPermissions(permission);
	return command;
}

const slash = (name: string, description: string) => new SlashCommandBuilder().setName(name).setDescription(description);
const menu = (name: string, type: ApplicationCommandType.User | ApplicationCommandType.Message) => new ContextMenuCommandBuilder().setName(name).setType(type);

/** Works for anyone who linked their Clipify account. A team member can pick one of several channels. */
const ownChannel = (command: SlashCommandBuilder) => anywhere(command).addStringOption((option) => option.setName("channel").setDescription("Which of your channels, your own by default").setMaxLength(25).setAutocomplete(true));

export const discordCommands = [
	anywhere(slash("clips", "Show the most watched Twitch clips of a streamer"))
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setMinLength(3).setMaxLength(25).setAutocomplete(true))
		.addStringOption((option) =>
			option
				.setName("period")
				.setDescription("Which clips to show")
				.addChoices(...periods),
		)
		.toJSON(),
	anywhere(slash("random", "Post a random Twitch clip of a streamer"))
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setMinLength(3).setMaxLength(25).setAutocomplete(true))
		.toJSON(),
	inServer(slash("vote", "Let the server vote for the best clip"), PermissionFlagsBits.ManageMessages)
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setMinLength(3).setMaxLength(25).setAutocomplete(true))
		.addStringOption((option) =>
			option
				.setName("period")
				.setDescription("Which clips to vote on, the last 7 days by default")
				.addChoices(...periods),
		)
		.addIntegerOption((option) => option.setName("hours").setDescription("How long the vote runs, 24 hours by default").setMinValue(1).setMaxValue(168))
		.toJSON(),
	inServer(slash("follow", "Post a streamer's best clips here after every stream"), PermissionFlagsBits.ManageGuild)
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setRequired(true).setMinLength(3).setMaxLength(25).setAutocomplete(true))
		.addChannelOption((option) => option.setName("channel").setDescription("Where to post, this channel by default").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
		.addStringOption((option) => option.setName("posts").setDescription("What to post, the best clips by default").addChoices({ name: "Best clips after each stream", value: "clips" }, { name: "When the stream starts", value: "live" }, { name: "Both", value: "both" }))
		.toJSON(),
	inServer(slash("unfollow", "Stop posting about a streamer"), PermissionFlagsBits.ManageGuild)
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setRequired(true).setMinLength(3).setMaxLength(25).setAutocomplete(true))
		.toJSON(),
	inServer(slash("following", "Show which streamers this server follows"), PermissionFlagsBits.ManageGuild).toJSON(),
	anywhere(slash("connect", "Link your Clipify account to control your channel from Discord")).toJSON(),
	ownChannel(slash("overlay", "Control your Clipify overlay: pause, skip, volume and queue")).toJSON(),
	ownChannel(slash("posts", "Approve or skip clips that wait to be posted")).toJSON(),
	ownChannel(slash("stats", "See how your clips are doing")).toJSON(),
	anywhere(slash("help", "See what Clipify can do")).toJSON(),
	anywhere(menu(USER_CLIPS_COMMAND, ApplicationCommandType.User)).toJSON(),
	anywhere(menu(USER_RANDOM_COMMAND, ApplicationCommandType.User)).toJSON(),
	anywhere(menu(MESSAGE_CLIPS_COMMAND, ApplicationCommandType.Message)).toJSON(),
	anywhere(menu(MESSAGE_SAVE_COMMAND, ApplicationCommandType.Message)).toJSON(),
	inServer(menu(MESSAGE_PLAY_COMMAND, ApplicationCommandType.Message), PermissionFlagsBits.ManageGuild).toJSON(),
];
