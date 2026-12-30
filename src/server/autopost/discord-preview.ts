import "server-only";
import { ApplicationCommandType, ApplicationIntegrationType, ContextMenuCommandBuilder, InteractionContextType, InteractionResponseType, InteractionType, LabelBuilder, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from "discord.js";
import { isPreviewEnv, resolveBaseUrl } from "@lib/baseUrl";

const PREVIEW_MODAL = "preview";
const COMMAND_NAME = /^Set preview \(now (.+)\)$/;

/** All previews share the test bot, so each needs a name to be chosen by: its pull request number, or "local". Null in production, which has its own bot. */
export function previewName(env: NodeJS.ProcessEnv = process.env) {
	if (isPreviewEnv(env)) return /^\D*(\d+)\./.exec(resolveBaseUrl(env).hostname)?.[1] ?? null;
	return env.NODE_ENV === "development" ? "local" : null;
}

/** An entry in the menu behind a right click on the bot. Its name says which preview was chosen, so the choice survives restarts without a place to store it. */
export const previewCommand = (chosen: string) => new ContextMenuCommandBuilder().setName(`Set preview (now ${chosen})`).setType(ApplicationCommandType.User).setIntegrationTypes(ApplicationIntegrationType.GuildInstall).setContexts(InteractionContextType.Guild).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).toJSON();

export function chosenPreview(commands: unknown) {
	if (!Array.isArray(commands)) return null;
	for (const command of commands) {
		const chosen = COMMAND_NAME.exec(String(command?.name))?.[1];
		if (chosen) return chosen;
	}
	return null;
}

type Interaction = { type?: number; data?: unknown };

export const opensPreviewChoice = ({ type, data }: Interaction) => type === InteractionType.ApplicationCommand && COMMAND_NAME.test(String((data as { name?: string } | undefined)?.name));

export const previewModal = () => ({
	type: InteractionResponseType.Modal,
	data: new ModalBuilder()
		.setCustomId(PREVIEW_MODAL)
		.setTitle("Set preview")
		.addLabelComponents(new LabelBuilder().setLabel("Pull request number").setDescription('Or "local" for a development server').setTextInputComponent(new TextInputBuilder().setCustomId("number").setStyle(TextInputStyle.Short).setMaxLength(10).setRequired(true)))
		.toJSON(),
});

/** The preview somebody entered in the window, or null for every other interaction. */
export function requestedPreview({ type, data }: Interaction) {
	const modal = data as { custom_id?: string; components?: { component?: { value?: unknown } }[] } | undefined;
	if (type !== InteractionType.ModalSubmit || modal?.custom_id !== PREVIEW_MODAL) return null;
	return String(modal.components?.[0]?.component?.value ?? "")
		.trim()
		.replace(/^#/, "")
		.toLowerCase();
}
