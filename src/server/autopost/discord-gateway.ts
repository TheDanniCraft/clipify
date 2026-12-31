import "server-only";
import { Client, DiscordAPIError, DiscordjsError, DiscordjsErrorCodes, ActivityType, Events, GatewayDispatchEvents, InteractionResponseType, InteractionType, RESTJSONErrorCodes, Routes, type GatewayDispatchPayload } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { autopostProviderConfiguration } from "@/auth/autopost-providers";
import { syncDiscordCommands } from "./discord";
import { answerDiscordInteraction, discordReply } from "./discord-interactions";
import { opensPreviewChoice, previewModal, previewName, requestedPreview } from "./discord-preview";

declare global {
	var __discordBot: Client | undefined;
}

const SLOW_BUTTON_MS = 2000;

/** During a deployment more than one server is connected; the first answer wins and Discord turns the other down. */
const alreadyAnswered = (error: unknown) => error instanceof DiscordAPIError && (error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged || error.code === RESTJSONErrorCodes.UnknownInteraction);

/** The chosen preview gets this long to answer before the others say that it is not running. */
const PREVIEW_WAIT_MS = 2000;

/** Every preview hears which one somebody chose. The chosen one takes over the test bot, the others check afterwards whether that happened. */
async function answerPreviewChoice(own: string, requested: string, respond: (body: unknown) => Promise<unknown>) {
	if (requested === own) {
		await syncDiscordCommands({ claim: true });
		return respond(discordReply(`Preview ${own} answers now.`));
	}
	await new Promise((resolve) => setTimeout(resolve, PREVIEW_WAIT_MS));
	try {
		await respond(discordReply("This preview is not running. Nothing changed."));
	} finally {
		await syncDiscordCommands();
	}
}

/** Keeps the bot online and answers its commands. Does nothing while it is connected or without a bot token. */
export async function connectDiscordBot() {
	const token = autopostProviderConfiguration("discord")?.botToken;
	if (!token || globalThis.__discordBot) return;
	const client = new Client({ intents: [], presence: { status: "online", activities: [{ type: ActivityType.Custom, name: "Clipify", state: "Posting the best clips after every stream" }] } });
	globalThis.__discordBot = client;
	const disconnect = async () => {
		if (globalThis.__discordBot === client) globalThis.__discordBot = undefined;
		await client.destroy();
	};
	client.on(Events.Error, (error) => captureUnexpectedError(error, "discord-bot", "connection"));
	client.on(Events.Invalidated, () => void disconnect());
	client.on(Events.Raw as string, (packet: GatewayDispatchPayload) => {
		if (packet.t !== GatewayDispatchEvents.InteractionCreate) return;
		void (async () => {
			const { id, token: reply } = packet.d;
			const respond = (body: unknown) => client.rest.post(Routes.interactionCallback(id, reply), { body, auth: false });
			const own = previewName();
			if (own) {
				// Every preview offers the window, so it also opens when the chosen one is gone.
				if (opensPreviewChoice(packet.d)) return void (await respond(previewModal()));
				const requested = requestedPreview(packet.d);
				if (requested !== null) return void (await answerPreviewChoice(own, requested, respond));
				if (globalThis.__discordPreview !== own) return;
			}
			const answer = answerDiscordInteraction(packet.d);
			const first = packet.d.type === InteractionType.MessageComponent ? await Promise.race([answer, new Promise<"slow">((resolve) => setTimeout(resolve, SLOW_BUTTON_MS, "slow"))]) : await answer;
			if (first !== "slow") return void (first && (await respond(first)));
			// Discord waits 3 seconds. A button that asks Twitch first can take longer, so its answer follows.
			await respond({ type: InteractionResponseType.DeferredMessageUpdate });
			const late = await answer;
			if (!late || !("data" in late)) return;
			if (late.type === InteractionResponseType.UpdateMessage) await client.rest.patch(Routes.webhookMessage(packet.d.application_id, reply), { body: late.data, auth: false });
			else await client.rest.post(Routes.webhook(packet.d.application_id, reply), { body: late.data, auth: false });
		})().catch((error) => {
			if (!alreadyAnswered(error)) captureUnexpectedError(error, "discord-bot", "answer-command");
		});
	});
	try {
		await client.login(token);
	} catch (error) {
		// A wrong token does not get better by trying again; anything else is retried with the next scheduler run.
		if (error instanceof DiscordjsError && error.code === DiscordjsErrorCodes.TokenInvalid) await client.destroy();
		else await disconnect();
		throw error;
	}
}
