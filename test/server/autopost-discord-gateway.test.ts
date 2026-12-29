/** @jest-environment node */
import { EventEmitter } from "node:events";
jest.mock("server-only", () => ({}));
const clients: (EventEmitter & { options: { intents: unknown[]; presence: { status: string } }; destroy: jest.Mock; rest: { post: jest.Mock; patch: jest.Mock } })[] = [];
const login = jest.fn();
jest.mock("discord.js", () => {
	const { EventEmitter: Emitter } = jest.requireActual("node:events");
	class Client extends Emitter {
		login = login;
		destroy = jest.fn().mockResolvedValue(undefined);
		rest = { post: jest.fn().mockResolvedValue(undefined), patch: jest.fn().mockResolvedValue(undefined) };
		constructor(readonly options: unknown) {
			super();
			clients.push(this as never);
		}
	}
	return { ...jest.requireActual("discord.js"), Client };
});
const answer = jest.fn();
jest.mock("@/server/autopost/discord-interactions", () => ({ answerDiscordInteraction: (...args: unknown[]) => answer(...args) }));
const capture = jest.fn();
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => capture(...args) }));
import { DiscordAPIError } from "discord.js";
import { connectDiscordBot } from "@/server/autopost/discord-gateway";

const flush = () => new Promise((resolve) => setImmediate(resolve));
beforeEach(() => {
	clients.length = 0;
	globalThis.__discordBot = undefined;
	login.mockReset().mockResolvedValue("ok");
	answer.mockReset().mockResolvedValue({ type: 4 });
	capture.mockReset();
	Object.assign(process.env, { DISCORD_CLIENT_ID: "client", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot" });
});

it("goes online once and answers commands", async () => {
	await connectDiscordBot();
	await connectDiscordBot();
	expect(clients).toHaveLength(1);
	expect(clients[0].options).toMatchObject({ intents: [], presence: { status: "online" } });
	clients[0].emit("raw", { t: "GUILD_CREATE", d: {} });
	clients[0].emit("raw", { t: "INTERACTION_CREATE", d: { id: "1", token: "t" } });
	await flush();
	expect(answer).toHaveBeenCalledTimes(1);
	expect(clients[0].rest.post).toHaveBeenCalledWith("/interactions/1/t/callback", { body: { type: 4 }, auth: false });
});

it("stays quiet when another server answered first or none should", async () => {
	await connectDiscordBot();
	const rejected = (code: number) => new DiscordAPIError({ code, message: "x" }, code, 400, "POST", "https://discord.com", { body: undefined, files: undefined });
	clients[0].rest.post.mockRejectedValueOnce(rejected(40060)).mockRejectedValueOnce(rejected(50035));
	for (let i = 0; i < 2; i++) clients[0].emit("raw", { t: "INTERACTION_CREATE", d: { id: "1", token: "t" } });
	await flush();
	expect(capture).toHaveBeenCalledTimes(1);
	answer.mockResolvedValue(null);
	clients[0].emit("raw", { t: "INTERACTION_CREATE", d: { id: "2", token: "t" } });
	await flush();
	expect(clients[0].rest.post).toHaveBeenCalledTimes(2);
});

it("tries again after an outage and after Discord ends the session", async () => {
	login.mockRejectedValueOnce(new Error("offline"));
	await expect(connectDiscordBot()).rejects.toThrow("offline");
	await connectDiscordBot();
	expect(clients).toHaveLength(2);
	clients[1].emit("invalidated");
	await flush();
	await connectDiscordBot();
	expect(clients).toHaveLength(3);
});

it("does nothing without a bot token", async () => {
	delete process.env.DISCORD_BOT_TOKEN;
	await connectDiscordBot();
	expect(clients).toHaveLength(0);
});

it("asks Discord to wait when a button takes longer", async () => {
	jest.useFakeTimers();
	try {
		await connectDiscordBot();
		const { post, patch } = clients[0].rest;
		const press = async (response: unknown) => {
			let finish!: (value: unknown) => void;
			answer.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
			clients[0].emit("raw", { t: "INTERACTION_CREATE", d: { id: "1", token: "t", type: 3, application_id: "app" } });
			await jest.advanceTimersByTimeAsync(2000);
			expect(post).toHaveBeenLastCalledWith("/interactions/1/t/callback", { body: { type: 6 }, auth: false });
			finish(response);
			await jest.advanceTimersByTimeAsync(0);
		};
		await press({ type: 7, data: { flags: 1 } });
		expect(patch).toHaveBeenCalledWith("/webhooks/app/t/messages/@original", { body: { flags: 1 }, auth: false });
		await press({ type: 4, data: { flags: 2 } });
		expect(post).toHaveBeenLastCalledWith("/webhooks/app/t", { body: { flags: 2 }, auth: false });
	} finally {
		jest.useRealTimers();
	}
});
