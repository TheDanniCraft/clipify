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
jest.mock("@/server/autopost/discord-interactions", () => ({ answerDiscordInteraction: (...args: unknown[]) => answer(...args), discordReply: (text: string) => ({ text }) }));
const capture = jest.fn();
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => capture(...args) }));
import { DiscordAPIError } from "discord.js";
import { syncDiscordCommands } from "@/server/autopost/discord";
import { connectDiscordBot } from "@/server/autopost/discord-gateway";
import { previewName } from "@/server/autopost/discord-preview";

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

describe("previews that share the test bot", () => {
	const environment = { ...process.env };
	const discord = { commands: [] as { name: string; description?: string }[] };
	const choose = (number: string) => ({ t: "INTERACTION_CREATE", d: { id: number, token: "t", type: 5, data: { custom_id: "preview", components: [{ type: 18, component: { type: 4, custom_id: "number", value: number } }] } } });
	const menu = { t: "INTERACTION_CREATE", d: { id: "menu", token: "t", type: 2, data: { name: "Set preview (now 700)", type: 2 } } };
	const help = { t: "INTERACTION_CREATE", d: { id: "help", token: "t", type: 2, data: { name: "help", type: 1 } } };
	const answers = () => clients[0].rest.post.mock.calls.map(([, { body }]) => body.text ?? body.type);
	const names = () => discord.commands.map(({ name }) => name);
	beforeEach(() => {
		discord.commands = [];
		globalThis.__discordPreview = undefined;
		Object.assign(process.env, { IS_PREVIEW: "true", COOLIFY_URL: "https://beta-667.clipify.example", COOLIFY_RESOURCE_UUID: "app" });
		jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
			if (String(url).endsWith("/emojis")) return Response.json({ items: [] });
			if (init?.method === "PUT") discord.commands = JSON.parse(String(init.body));
			return Response.json(discord.commands);
		});
	});
	afterEach(() => {
		jest.restoreAllMocks();
		jest.useRealTimers();
		process.env = { ...environment };
	});

	it("claims a bot nobody uses and stays quiet once another preview was chosen", async () => {
		await expect(syncDiscordCommands()).resolves.toBe(true);
		expect(discord.commands.at(-1)).toMatchObject({ name: "Set preview (now 667)", type: 2, default_member_permissions: "32" });
		await connectDiscordBot();
		clients[0].emit("raw", help);
		await flush();
		expect(answers()).toEqual([4]);

		discord.commands = [{ name: "Set preview (now 700)" }];
		await expect(syncDiscordCommands()).resolves.toBe(false);
		expect(names()).toEqual(["Set preview (now 700)"]);
		clients[0].emit("raw", help);
		await flush();
		expect(answers()).toEqual([4]);
	});

	it("takes over when it is chosen and publishes its own commands", async () => {
		discord.commands = [{ name: "Set preview (now 700)" }];
		await syncDiscordCommands();
		await connectDiscordBot();
		clients[0].emit("raw", menu);
		await flush();
		expect(clients[0].rest.post.mock.calls[0][1].body).toMatchObject({ type: 9, data: { custom_id: "preview" } });
		clients[0].rest.post.mockClear();
		clients[0].emit("raw", choose("#667"));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(answers()).toEqual(["Preview 667 answers now."]);
		expect(names()).toContain("help");
		clients[0].emit("raw", help);
		await flush();
		expect(answers()).toHaveLength(2);
	});

	it("hands over to a running preview and says when the chosen one is not running", async () => {
		await syncDiscordCommands();
		await connectDiscordBot();
		clients[0].emit("raw", choose("999"));
		await new Promise((resolve) => setTimeout(resolve, 2200));
		expect(answers()).toEqual(["This preview is not running. Nothing changed."]);
		expect(globalThis.__discordPreview).toBe("667");

		clients[0].rest.post.mockRejectedValueOnce(new DiscordAPIError({ code: 40060, message: "x" }, 40060, 400, "POST", "https://discord.com", { body: undefined, files: undefined }));
		clients[0].emit("raw", choose("700"));
		discord.commands = [{ name: "Set preview (now 700)" }];
		await new Promise((resolve) => setTimeout(resolve, 2200));
		expect(globalThis.__discordPreview).toBe("700");
		expect(capture).not.toHaveBeenCalled();
	});
});

it("knows previews by their number and never treats production as one", () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;
	expect(previewName(env({ IS_PREVIEW: "true", COOLIFY_URL: "https://beta-12.clipify.example", COOLIFY_RESOURCE_UUID: "app" }))).toBe("12");
	expect(previewName(env({ NODE_ENV: "development" }))).toBe("local");
	expect(previewName(env({ NODE_ENV: "production", COOLIFY_URL: "https://clipify.us", COOLIFY_RESOURCE_UUID: "app" }))).toBeNull();
});
