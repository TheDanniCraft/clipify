/** @jest-environment node */
jest.mock("server-only", () => ({}));
import { postDiscordClip } from "@/server/autopost/discord";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

it("repeats a failed request with the same nonce, so Discord can recognise it", async () => {
	Object.assign(process.env, { DISCORD_CLIENT_ID: "client", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot" });
	const bodies: { nonce: string; enforce_nonce: boolean }[] = [];
	const answers = [504, 504, 504, 504];
	globalThis.fetch = jest.fn(async (_url, init) => {
		bodies.push(JSON.parse(String((init!.body as FormData).get("payload_json"))));
		return new Response("{}", { status: answers.shift() ?? 200, headers: { "content-type": "application/json" } });
	}) as unknown as typeof fetch;
	const post = { nonce: "post-1", guildId: "123456789012345678", channelId: "223456789012345678", title: "Clutch", caption: "", clipUrl: "https://clips.twitch.tv/x", video: new Uint8Array(8), signal: new AbortController().signal };
	await expect(postDiscordClip(post)).rejects.toMatchObject({ code: "discord_unavailable", retryable: true });
	// One immediate retry; later attempts belong to the queue.
	expect(bodies).toHaveLength(2);
	expect(bodies.map(({ nonce, enforce_nonce }) => [nonce, enforce_nonce])).toEqual([
		["post-1", true],
		["post-1", true],
	]);
});
