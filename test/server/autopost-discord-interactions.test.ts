/** @jest-environment node */
jest.mock("server-only", () => ({}));
const select = jest.fn();
jest.mock("@/db/client", () => ({ db: { select: (...args: unknown[]) => select(...args) } }));
jest.mock("@/server/autopost/accounts", () => ({ creatorNotSuspended: () => undefined }));
const readStreamClips = jest.fn();
jest.mock("@/server/autopost/runs", () => ({ readStreamClips: (...args: unknown[]) => readStreamClips(...args) }));
import { generateKeyPairSync, sign } from "node:crypto";
import { handleDiscordInteraction, verifyDiscordSignature } from "@/server/autopost/discord-interactions";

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
const clip = (id: string, views: number) => ({ id, title: `Clip ${id}`, url: `https://clips.twitch.tv/${id}`, view_count: views, creator_name: "viewer", thumbnail_url: `https://clips-media.example/${id}.jpg` });

beforeEach(() => {
	select.mockReset();
	readStreamClips.mockReset();
});

it("accepts only requests signed with the application key", () => {
	const { publicKey, privateKey } = generateKeyPairSync("ed25519");
	const raw = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("hex");
	const body = JSON.stringify({ type: 1 });
	const signature = sign(null, Buffer.from(`1700000000${body}`), privateKey).toString("hex");
	expect(verifyDiscordSignature(raw, signature, "1700000000", body)).toBe(true);
	expect(verifyDiscordSignature(raw, signature, "1700000001", body)).toBe(false);
	expect(verifyDiscordSignature(raw, null, "1700000000", body)).toBe(false);
});

it("answers Discord's ping", async () => {
	expect(await handleDiscordInteraction({ type: 1 })).toEqual({ type: 1 });
});

it("shows the server's streamer's most viewed clips as a Components V2 message", async () => {
	queueRows([{ id: "creator-1", username: "BrowserCreator" }]);
	readStreamClips.mockResolvedValue([clip("a", 5), clip("b", 50)]);
	const response = await handleDiscordInteraction(command([], "123456789012345678"), new Date("2026-12-20T12:00:00Z"));
	expect(response).toMatchObject({ type: 4, data: { flags: 1 << 15 } });
	const json = JSON.stringify(response);
	expect(json.indexOf("Clip b")).toBeLessThan(json.indexOf("Clip a"));
	expect(json).toContain("Top clips from BrowserCreator");
	expect(readStreamClips.mock.calls[0][1]).toEqual(new Date("2026-12-13T12:00:00Z"));
});

it("does not reveal streamers who do not share clips through Clipify", async () => {
	queueRows([], []);
	const response = await handleDiscordInteraction(command([{ name: "streamer", value: "someone_else" }]));
	expect(response).toMatchObject({ type: 4, data: { flags: (1 << 15) | (1 << 6) } });
	expect(JSON.stringify(response)).toContain("does not share clips through Clipify yet");
	expect(readStreamClips).not.toHaveBeenCalled();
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
