import "server-only";
import { ApplicationCommandType, InteractionContextType, ApplicationIntegrationType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { isPreviewEnv, resolveBaseUrl } from "@lib/baseUrl";

export const PREVIEW_COMMAND = "preview";
const DESCRIPTION = "Choose which preview answers, now ";

/** All previews share the test bot, so each needs a name to be chosen by: its pull request number, or "local". Null in production, which has its own bot. */
export function previewName(env: NodeJS.ProcessEnv = process.env) {
	if (isPreviewEnv(env)) return /^\D*(\d+)\./.exec(resolveBaseUrl(env).hostname)?.[1] ?? null;
	return env.NODE_ENV === "development" ? "local" : null;
}

/** The command's own description says which preview was chosen, so the choice survives restarts without a place to store it. */
export const previewCommand = (chosen: string) =>
	new SlashCommandBuilder()
		.setName(PREVIEW_COMMAND)
		.setDescription(`${DESCRIPTION}${chosen}`)
		.setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
		.setContexts(InteractionContextType.Guild)
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addStringOption((option) => option.setName("number").setDescription('Pull request number, or "local"').setRequired(true).setMaxLength(10))
		.toJSON();

export function chosenPreview(commands: unknown) {
	const description = Array.isArray(commands) ? (commands.find((command) => command?.name === PREVIEW_COMMAND)?.description as unknown) : null;
	return typeof description === "string" && description.startsWith(DESCRIPTION) ? description.slice(DESCRIPTION.length) : null;
}

/** The preview somebody asks for with /preview, or null for every other interaction. */
export function requestedPreview(interaction: { data?: unknown }) {
	const data = interaction.data as { name?: string; type?: number; options?: { name: string; value?: unknown }[] } | undefined;
	if (data?.name !== PREVIEW_COMMAND || data.type !== ApplicationCommandType.ChatInput) return null;
	return String(data.options?.find(({ name }) => name === "number")?.value ?? "")
		.trim()
		.replace(/^#/, "")
		.toLowerCase();
}
