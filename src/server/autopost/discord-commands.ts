import { ApplicationIntegrationType, InteractionContextType, SlashCommandBuilder } from "discord.js";

export const CLIPS_PERIODS = { "1": "the last 24 hours", "7": "the last 7 days", "30": "the last 30 days" } as const;

/** Available in servers that added Clipify and, after a user install, in every DM and group chat. */
export const discordCommands = [
	new SlashCommandBuilder()
		.setName("clips")
		.setDescription("Show the most watched Twitch clips of a streamer")
		.setIntegrationTypes(ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall)
		.setContexts(InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel)
		.addStringOption((option) => option.setName("streamer").setDescription("Twitch name of the streamer").setMinLength(3).setMaxLength(25))
		.addStringOption((option) => option.setName("period").setDescription("Which clips to show").addChoices({ name: "Last 24 hours", value: "1" }, { name: "Last 7 days", value: "7" }, { name: "Last 30 days", value: "30" }))
		.toJSON(),
];
