import "server-only";
import { Client, DiscordAPIError, DiscordjsError, DiscordjsErrorCodes, ActivityType, Events, GatewayDispatchEvents, RESTJSONErrorCodes, Routes, type GatewayDispatchPayload } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { autopostProviderConfiguration } from "@/auth/autopost-providers";
import { answerDiscordInteraction } from "./discord-interactions";

declare global {
	var __discordBot: Client | undefined;
}

/** During a deployment, or with several previews, more than one server is connected; the first answer wins and Discord turns the other down. */
const alreadyAnswered = (error: unknown) => error instanceof DiscordAPIError && (error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged || error.code === RESTJSONErrorCodes.UnknownInteraction);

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
			const response = await answerDiscordInteraction(packet.d);
			if (response) await client.rest.post(Routes.interactionCallback(packet.d.id, packet.d.token), { body: response, auth: false });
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
