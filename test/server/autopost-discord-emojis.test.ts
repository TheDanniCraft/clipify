/** @jest-environment node */
export {};
const capture = jest.fn();
jest.mock("server-only", () => ({}));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => capture(...args) }));
import sharp from "sharp";
import type { REST } from "discord.js";
import { buttonEmoji, emoji, emojiImage, syncDiscordEmojis } from "@/server/autopost/discord-emojis";

beforeEach(() => {
	capture.mockReset();
	globalThis.__discordEmojis = undefined;
});

it("uploads only missing emojis and uses standard ones until then", async () => {
	expect(emoji("clips")).toBe("🏆");
	expect(buttonEmoji("clips")).toEqual({ name: "🏆" });
	const items = [{ name: "clipify_random_1", id: "1" }];
	const post = jest.fn(async (_route: string, { body }: { body: { name: string; image: string } }) => void items.push({ name: body.name, id: String(items.length + 1) }));
	const rest = { get: async () => ({ items: [...items] }), post } as unknown as REST;
	await syncDiscordEmojis(rest, "client");
	const uploaded = post.mock.calls.map(([, { body }]) => body.name);
	expect(uploaded).toContain("clipify_clips_1");
	expect(uploaded).not.toContain("clipify_random_1");
	expect(emoji("random")).toBe("<:clipify_random_1:1>");
	expect(buttonEmoji("random")).toEqual({ id: "1", name: "clipify_random_1" });
	post.mockClear();
	await syncDiscordEmojis(rest, "client");
	expect(post).not.toHaveBeenCalled();
	expect(capture).not.toHaveBeenCalled();
});

it("keeps the bot working when Discord refuses the emojis", async () => {
	const rest = { get: async () => ({ items: [] }), post: jest.fn().mockRejectedValue(new Error("no")) } as unknown as REST;
	await expect(syncDiscordEmojis(rest, "client")).resolves.toBeUndefined();
	expect(capture).toHaveBeenCalledTimes(1);
	expect(emoji("vote")).toBe("🗳️");
});

it("draws images Discord accepts", async () => {
	const image = await emojiImage("play");
	expect(await sharp(image).metadata()).toMatchObject({ format: "png", width: 128, height: 128 });
	expect(image.length).toBeLessThan(256 * 1024);
});
