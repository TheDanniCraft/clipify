/** @jest-environment node */
jest.mock("server-only", () => ({}));
const select = jest.fn();
jest.mock("@/db/client", () => ({ db: { select: (...args: unknown[]) => select(...args) } }));
jest.mock("@/server/autopost/accounts", () => ({ creatorNotSuspended: () => undefined }));
const readStreamClips = jest.fn();
jest.mock("@/server/autopost/runs", () => ({ readStreamClips: (...args: unknown[]) => readStreamClips(...args) }));
const [handleClip, canUseChatCommands, addToQueue, sendMessage] = [jest.fn(), jest.fn(), jest.fn(), jest.fn()];
jest.mock("@actions/twitch", () => ({ handleClip: (...args: unknown[]) => handleClip(...args) }));
jest.mock("@actions/commands", () => ({ canUseChatCommands: (...args: unknown[]) => canUseChatCommands(...args) }));
jest.mock("@actions/websocket", () => ({ sendMessage: (...args: unknown[]) => sendMessage(...args) }));
jest.mock("@/server/clip-queue", () => ({ addVerifiedDiscordClipToModQueue: (...args: unknown[]) => addToQueue(...args) }));
import { discordCommands } from "@/server/autopost/discord-commands";
import { handleDiscordInteraction } from "@/server/autopost/discord-interactions";
import { runMcpProbe } from "../support/mcp/probe";

/** Each select() resolves to the next queued rows, whatever the chained query looks like. */
function queueRows(...results: unknown[][]) {
	for (const rows of results) {
		const chain: Record<string, unknown> = {};
		for (const method of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit"]) chain[method] = () => chain;
		chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(rows).then(resolve);
		select.mockReturnValueOnce(chain);
	}
}
const command = (options: { name: string; value: string }[] = [], guild_id?: string) => ({ type: 2, guild_id, data: { name: "clips", options } });
const clip = (id: string, views: number, created_at = new Date().toISOString()) => ({ id, created_at, title: `Clip ${id}`, url: `https://clips.twitch.tv/${id}`, view_count: views, creator_name: "viewer", thumbnail_url: `https://clips-media.example/${id}.jpg` });

beforeEach(() => {
	select.mockReset();
	readStreamClips.mockReset();
});

it("shows the server's streamer's most viewed clips only to whoever asked", async () => {
	queueRows([{ id: "creator-1", username: "BrowserCreator" }]);
	readStreamClips.mockResolvedValue([clip("a", 5, "2026-12-19T12:00:00Z"), clip("b", 50, "2026-12-18T12:00:00Z"), clip("old", 900, "2026-11-01T12:00:00Z")]);
	const response = await handleDiscordInteraction(command([], "123456789012345678"), new Date("2026-12-20T12:00:00Z"));
	expect(response).toMatchObject({ type: 4, data: { flags: (1 << 15) | (1 << 6) } });
	const json = JSON.stringify(response);
	expect(json.indexOf("Clip b")).toBeLessThan(json.indexOf("Clip a"));
	expect(json).toContain("Top clips from BrowserCreator");
	expect(json).toContain("the last 7 days");
	expect(json).not.toContain("Clip old");
});

it("falls back to older clips unless a period was chosen", async () => {
	const now = new Date("2026-12-20T12:00:00Z");
	const ask = async (clips: unknown[], options: { name: string; value: string }[] = []) => {
		queueRows([{ id: "creator-1", username: "BrowserCreator" }]);
		readStreamClips.mockResolvedValue(clips);
		return JSON.stringify(await handleDiscordInteraction(command(options, "123456789012345678"), now));
	};
	const month = await ask([clip("month", 5, "2026-12-01T12:00:00Z"), clip("old", 900, "2026-06-01T12:00:00Z")]);
	expect(month).toContain("the last 30 days");
	expect(month).not.toContain("Clip old");
	const old = await ask([clip("old", 900, "2026-06-01T12:00:00Z")]);
	expect(old).toContain("all time");
	expect(old).toContain("Clip old");
	expect(await ask([])).toContain("No clips yet.");
	expect(await ask([], [{ name: "period", value: "7" }])).toContain("No clips from the last 7 days yet.");
	expect(readStreamClips.mock.lastCall![1]).toEqual(new Date("2026-12-13T12:00:00Z"));
});

it("does not reveal streamers without a public page", async () => {
	queueRows([], []);
	const response = await handleDiscordInteraction(command([{ name: "streamer", value: "someone_else" }]));
	expect(response).toMatchObject({ type: 4, data: { flags: (1 << 15) | (1 << 6) } });
	expect(JSON.stringify(response)).toContain("has no public clips on Clipify");
	expect(readStreamClips).not.toHaveBeenCalled();
});

const menu = (type: 2 | 3, name: string, resolved: object, guild_id?: string) => ({ type: 2, guild_id, data: { type, name, target_id: "42", resolved } });
const answer = async (interaction: unknown) => {
	const response = await handleDiscordInteraction(interaction);
	return { flags: (response as { data: { flags: number } }).data.flags, json: JSON.stringify(response) };
};

it("shows the clips of a person from the right-click menu only to whoever asked", async () => {
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	const person = { users: { "42": { username: "discord_name" } } };
	queueRows([{ id: "creator-1", username: "BrowserCreator" }]);
	const connected = await answer(menu(2, "Show clips", person, "123456789012345678"));
	expect(connected.json).toContain("Top clips from BrowserCreator");
	expect(connected.flags & 64).toBe(64);
	queueRows([{ id: "creator-2", username: "Discord_Name" }]);
	expect((await answer(menu(2, "Show clips", person))).json).toContain("Top clips from Discord");
	queueRows([], []);
	expect((await answer(menu(2, "Show clips", person, "123456789012345678"))).json).toContain("has no public clips on Clipify");
});

it("finds the streamer behind a message", async () => {
	const name = "More clips from this streamer";
	const message = (content: string, components: unknown[] = []) => menu(3, name, { messages: { "42": { content, components } } });
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	queueRows([{ id: "creator-1", username: "Poster" }]);
	expect((await answer(message("", [{ type: 17, components: [{ type: 1, components: [{ type: 2, url: "https://clips.twitch.tv/Some-Clip_1" }] }] }]))).json).toContain("Top clips from Poster");
	queueRows([], [{ id: "creator-2", username: "linked" }]);
	expect((await answer(message("look https://www.twitch.tv/linked/clip/Other-Clip"))).json).toContain("Top clips from linked");
	queueRows([]);
	expect((await answer(message("https://twitch.tv/unknown_one"))).json).toContain("no public clips");
	expect((await answer(message("hello"))).json).toContain("no Twitch link");
	expect(select).toHaveBeenCalledTimes(4);
});

it("asks for a streamer in a user install without a server", async () => {
	queueRows([]);
	const response = await handleDiscordInteraction(command());
	expect(JSON.stringify(response)).toContain("Add `streamer`");
});

it("keeps a clip title from adding its own link", async () => {
	queueRows([{ id: "1", username: "streamer" }]);
	readStreamClips.mockResolvedValue([{ ...clip("a", 5), title: "x](https://evil.example) [y" }]);
	const content = JSON.stringify(await handleDiscordInteraction(command([{ name: "streamer", value: "streamer" }])));
	expect(content).toContain(String.raw`[x\\](evil.example) \\[y](https://clips.twitch.tv/a)`);
});

it("links to the creator page only while it is public", async () => {
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	const ask = () => handleDiscordInteraction(command([{ name: "streamer", value: "streamer" }]));
	queueRows([{ id: "1", username: "Streamer", publicPage: true }]);
	expect(JSON.stringify(await ask())).toContain("https://clipify.us/creators/streamer");
	queueRows([{ id: "1", username: "Streamer", publicPage: false }]);
	expect(JSON.stringify(await ask())).not.toContain("/creators/");
});

it("follows the creator page settings", () => {
	expect(runMcpProbe("discord-command-probe", [], 60000)).toEqual({ ok: true });
}, 65000);

const slash = (name: string, options: { name: string; value: string | number }[], more: object = {}) => ({ type: 2, data: { name, options }, ...more });
const streamer = { name: "streamer", value: "streamer" };
const creatorRow = { id: "1", username: "streamer", publicPage: true };
const SEND = String(1 << 11);

it("shows clips to everyone only through the button and only to people who may write", async () => {
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	queueRows([creatorRow]);
	const own = await handleDiscordInteraction(slash("clips", [streamer, { name: "period", value: "30" }]));
	expect(own).toMatchObject({ data: { flags: 32768 | 64, components: [{}, { components: [{ custom_id: "share:1:30" }] }] } });
	const press = (permissions: string, custom_id = "share:1:30", type = 0) => handleDiscordInteraction({ type: 3, guild_id: "9", channel: { type }, member: { permissions }, data: { custom_id } });
	queueRows([], [creatorRow]);
	const shared = await press(SEND);
	expect(shared).toMatchObject({ type: 4, data: { flags: 32768 } });
	expect(JSON.stringify(shared)).toContain("the last 30 days");
	expect(JSON.stringify(shared)).not.toContain("custom_id");
	expect(JSON.stringify(await press("1024"))).toContain("cannot write in this channel");
	expect(JSON.stringify(await press(SEND, "share:1:30", 11))).toContain("cannot write in this channel");
	expect(JSON.stringify(await press(SEND, "other"))).toContain("does not work anymore");
	queueRows([], []);
	expect(JSON.stringify(await press(SEND))).toContain("no public clips on Clipify");
});

it("shows a random clip only to the person until it is shared", async () => {
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	queueRows([creatorRow]);
	const content = "A random clip from **streamer**: [Clip a](https://clips.twitch.tv/a)";
	const buttons = [{ components: [{ custom_id: "clip:1:a" }, { custom_id: "random:1" }] }];
	expect(await handleDiscordInteraction(slash("random", [streamer]))).toMatchObject({ type: 4, data: { content, flags: 64, components: buttons } });
	const press = (custom_id: string, permissions = SEND) => handleDiscordInteraction({ type: 3, guild_id: "9", channel: { type: 0 }, member: { permissions }, data: { custom_id } });
	queueRows([], [creatorRow]);
	expect(await press("random:1", "1024")).toMatchObject({ type: 7, data: { content, components: buttons } });
	queueRows([], [creatorRow]);
	expect(await press("clip:1:a")).toEqual({ type: 4, data: { content, allowed_mentions: { parse: [] } } });
	queueRows([], [creatorRow]);
	expect(JSON.stringify(await press("clip:1:gone"))).toContain("not available anymore");
	expect(JSON.stringify(await press("clip:1:a", "1024"))).toContain("cannot write in this channel");
	readStreamClips.mockResolvedValue([]);
	queueRows([creatorRow]);
	expect(JSON.stringify(await handleDiscordInteraction(slash("random", [streamer])))).toContain("has no clips yet");
	readStreamClips.mockResolvedValue([clip("a", 5)]);
	queueRows([creatorRow]);
	expect(JSON.stringify(await handleDiscordInteraction(menu(2, "Random clip", { users: { "42": { username: "streamer" } } })))).toContain("A random clip from");
});

it("starts a vote with the most watched clips", async () => {
	const vote = async (clips: unknown[], options: { name: string; value: string | number }[] = []) => {
		readStreamClips.mockResolvedValue(clips);
		queueRows([creatorRow]);
		return handleDiscordInteraction(slash("vote", [streamer, ...options]));
	};
	const seven = Array.from({ length: 7 }, (_, index) => ({ ...clip(String(index), index), title: `${index} ${"long ".repeat(20)}` }));
	const response = (await vote(seven, [{ name: "hours", value: 48 }])) as { data: { content: string; poll: { duration: number; answers: { poll_media: { text: string } }[] } } };
	expect(response.data.poll).toMatchObject({ duration: 48, allow_multiselect: false });
	expect(response.data.poll.answers).toHaveLength(5);
	expect(response.data.poll.answers[0].poll_media.text).toMatch(/^1\. 6 long/);
	expect(Math.max(...response.data.poll.answers.map(({ poll_media }) => poll_media.text.length))).toBeLessThanOrEqual(55);
	expect(response.data.content.length).toBeLessThanOrEqual(2000);
	expect(await vote([clip("a", 1), clip("b", 2)])).toMatchObject({ data: { poll: { duration: 24 } } });
	expect(JSON.stringify(await vote([clip("a", 1)]))).toContain("at least two clips");
});

it("sends a clip to the overlay only for the streamer of this server", async () => {
	const press = (content: string) => handleDiscordInteraction(menu(3, "Play on stream", { messages: { "42": { content } } }, "9"));
	const link = "https://clips.twitch.tv/Some-Clip";
	expect(JSON.stringify(await press("hello"))).toContain("no Twitch clip");
	queueRows([]);
	expect(JSON.stringify(await press(link))).toContain("connected it on the Clipify Automations page");
	expect(handleClip).not.toHaveBeenCalled();
	const other = { id: "2", username: "other", publicPage: true };
	handleClip.mockImplementation(async (_url, id) => (id === "2" ? { id: "Some-Clip", title: "Clutch" } : { errorCode: 4 }));
	canUseChatCommands.mockResolvedValue(true);
	addToQueue.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
	queueRows([creatorRow, other]);
	expect(JSON.stringify(await press(link))).toContain("will play in the overlay of **other**");
	expect(addToQueue).toHaveBeenCalledWith("2", "Some-Clip");
	expect(sendMessage).toHaveBeenCalledWith("command", { name: "play", data: { clip: { id: "Some-Clip", title: "Clutch" } } }, "2");
	queueRows([other]);
	expect(JSON.stringify(await press(link))).toContain("already waiting");
	canUseChatCommands.mockResolvedValue(false);
	queueRows([other]);
	expect(JSON.stringify(await press(link))).toContain("needs Clipify Pro");
	queueRows([creatorRow]);
	expect(JSON.stringify(await press(link))).toContain("Only clips from **streamer**");
	expect(sendMessage).toHaveBeenCalledTimes(1);
});

it("explains what it can do and leaves server commands to people who manage the server", async () => {
	expect(JSON.stringify(await handleDiscordInteraction(slash("help", [])))).toContain("`/clips`");
	globalThis.__discordCommandIds = new Map([["follow", "42"]]);
	const page = (await handleDiscordInteraction({ type: 3, data: { custom_id: "help:follow" } })) as { type: number };
	expect(page.type).toBe(7);
	expect(JSON.stringify(page)).toContain("🔔 </follow:42>");
	globalThis.__discordCommandIds = undefined;
	const restricted = Object.fromEntries(discordCommands.map((entry) => [entry.name, entry.default_member_permissions]));
	expect(restricted).toMatchObject({ follow: "32", unfollow: "32", following: "32", "Play on stream": "32", vote: "8192" });
	for (const entry of discordCommands.filter(({ default_member_permissions }) => default_member_permissions)) expect(entry).toMatchObject({ integration_types: [0], contexts: [0] });
});

it("keeps links working for titles with emojis or addresses", async () => {
	const linkFor = async (title: string) => {
		readStreamClips.mockResolvedValue([{ ...clip("a", 5), title }]);
		queueRows([creatorRow]);
		return ((await handleDiscordInteraction(slash("random", [streamer]))) as { data: { content: string } }).data.content.split(": ").slice(1).join(": ");
	};
	const url = "(https://clips.twitch.tv/a)";
	expect(await linkFor("Pro Nate 😈")).toBe(`[Pro Nate]${url}`);
	expect(await linkFor("GG 🇩🇪 1️⃣ 👍🏽 easy")).toBe(`[GG 1 easy]${url}`);
	expect(await linkFor("😂😂")).toBe(`[Twitch clip]${url}`);
	expect(await linkFor("see https://example.com now")).toBe(`[see example.com now]${url}`);
});

it("lets linked people manage their own channel and nobody else's", () => {
	expect(runMcpProbe("discord-creator-probe", [], 60000)).toEqual({ ok: true });
});
