/** @jest-environment node */
jest.mock("server-only", () => ({}));
const select = jest.fn();
jest.mock("@/db/client", () => ({ db: { select: (...args: unknown[]) => select(...args) } }));
jest.mock("@/server/autopost/accounts", () => ({ creatorNotSuspended: () => undefined }));
const readStreamClips = jest.fn();
jest.mock("@/server/autopost/runs", () => ({ readStreamClips: (...args: unknown[]) => readStreamClips(...args) }));
import { handleDiscordInteraction } from "@/server/autopost/discord-interactions";

/** Each select() resolves to the next queued rows, whatever the chained query looks like. */
function queueRows(...results: unknown[][]) {
	for (const rows of results) {
		const chain: Record<string, unknown> = {};
		for (const method of ["from", "innerJoin", "where", "limit"]) chain[method] = () => chain;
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

it("does not reveal streamers who do not share clips through Clipify", async () => {
	queueRows([], []);
	const response = await handleDiscordInteraction(command([{ name: "streamer", value: "someone_else" }]));
	expect(response).toMatchObject({ type: 4, data: { flags: (1 << 15) | (1 << 6) } });
	expect(JSON.stringify(response)).toContain("does not share clips through Clipify yet");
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
	expect((await answer(menu(2, "Show clips", person, "123456789012345678"))).json).toContain("does not share clips through Clipify yet");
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
	expect((await answer(message("https://twitch.tv/unknown_one"))).json).toContain("does not share clips");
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
	expect(content).toContain(String.raw`[x\\](https://evil.example) \\[y](https://clips.twitch.tv/a)`);
});
