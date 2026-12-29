/** @jest-environment node */
jest.mock("server-only", () => ({}));
const post = jest.fn();
const get = jest.fn();
jest.mock("discord.js", () => {
	const actual = jest.requireActual("discord.js");
	return { ...actual, REST: jest.fn().mockImplementation(() => ({ setToken: () => ({ post, get }), post })) };
});
import { DiscordAPIError, MessageFlags } from "discord.js";
import { DISCORD_UPLOAD_LIMIT, discordServerInstallUrl, discordUserInstallUrl, listDiscordChannels, listDiscordRoles, postDiscordClip } from "@/server/autopost/discord";
import { discordCommands } from "@/server/autopost/discord-commands";

beforeEach(() => {
	post.mockReset();
	get.mockReset();
	Object.assign(process.env, { DISCORD_CLIENT_ID: "client", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot" });
});
const input = (size: number) => ({ nonce: "post-1", guildId: "123456789012345678", channelId: "223456789012345678", title: "Clutch", caption: "Clipped by viewer", clipUrl: "https://clips.twitch.tv/x", video: new Uint8Array(size), signal: new AbortController().signal });

it("uploads small renders without pinging anyone", async () => {
	post.mockResolvedValue({ id: "9", channel_id: "223456789012345678" });
	const message = await postDiscordClip(input(1024));
	const [, options] = post.mock.calls[0];
	expect(options.files).toHaveLength(1);
	expect(options.body.allowed_mentions).toEqual({ parse: [] });
	expect(options.body.flags).toBe(MessageFlags.IsComponentsV2);
	const json = JSON.stringify(options.body.components);
	expect(json).toContain("attachment://clip.mp4");
	expect(json).toContain("Watch on Twitch");
	expect(message.url).toBe("https://discord.com/channels/123456789012345678/223456789012345678/9");
});

it("shows the preview and Twitch link when the render is above the upload limit", async () => {
	post.mockResolvedValue({ id: "9", channel_id: "1" });
	await postDiscordClip({ ...input(DISCORD_UPLOAD_LIMIT + 1), thumbnailUrl: "https://clips-media.example/thumb.jpg" });
	const [, options] = post.mock.calls[0];
	expect(options.files).toBeUndefined();
	const json = JSON.stringify(options.body.components);
	expect(json).toContain("https://clips.twitch.tv/x");
	expect(json).toContain("https://clips-media.example/thumb.jpg");
});

it("applies the creator's color, button and role ping", async () => {
	post.mockResolvedValue({ id: "9", channel_id: "1" });
	await postDiscordClip({ ...input(10), caption: "See https://clips.twitch.tv/Some_Clip_Name", style: { color: "#112233", buttonLabel: "Watch it", roleId: "323456789012345678" } });
	const [ping, card] = post.mock.calls[0][1].body.components;
	expect(ping.content).toBe("<@&323456789012345678>");
	expect(card.accent_color).toBe(0x112233);
	expect(JSON.stringify(card)).toContain("Watch it");
	expect(JSON.stringify(card)).toContain("https://clips.twitch.tv/Some_Clip_Name");
	expect(post.mock.calls[0][1].body.allowed_mentions).toEqual({ parse: [], roles: ["323456789012345678"] });
});

it("notifies the roles in a caption once per stream", async () => {
	post.mockResolvedValue({ id: "9", channel_id: "1" });
	const caption = "New clip for <@&323456789012345678> and <@&423456789012345678> <@&323456789012345678>";
	await postDiscordClip({ ...input(10), caption, style: { roleId: "523456789012345678", pingCaption: true } });
	const { components, allowed_mentions } = post.mock.calls[0][1].body;
	expect(JSON.stringify(components)).toContain(caption);
	expect(allowed_mentions).toEqual({ parse: [], roles: ["523456789012345678", "323456789012345678", "423456789012345678"] });
	await postDiscordClip({ ...input(10), caption, style: { pingCaption: false } });
	expect(post.mock.calls[1][1].body.allowed_mentions).toEqual({ parse: [] });
});

it("offers only roles that anyone may mention", async () => {
	get.mockResolvedValue([
		{ id: "123456789012345678", name: "@everyone", mentionable: true, position: 0 },
		{ id: "2", name: "Clips", mentionable: true, position: 1 },
		{ id: "3", name: "Mods", mentionable: false, position: 2 },
	]);
	expect(await listDiscordRoles("123456789012345678")).toEqual([{ id: "2", name: "Clips" }]);
});

it("falls back to the preview when Discord refuses the file", async () => {
	post.mockRejectedValueOnce(new DiscordAPIError({ code: 40005, message: "Request entity too large" }, 40005, 413, "POST", "/channels/x/messages", {})).mockResolvedValueOnce({ id: "9", channel_id: "1" });
	await expect(postDiscordClip({ ...input(10), thumbnailUrl: "https://clips-media.example/thumb.jpg" })).resolves.toMatchObject({ id: "9" });
	expect(post.mock.calls[1][1].files).toBeUndefined();
	expect(JSON.stringify(post.mock.calls[1][1].body.components)).toContain("https://clips-media.example/thumb.jpg");
});

it.each(["[Free Nitro](https://evil.example)", "a](https://evil.example) [b", "\\[x\\](https://evil.example)"])("never turns the clip title %s into a link with a hidden target", async (title) => {
	post.mockResolvedValue({ id: "9", channel_id: "1" });
	await postDiscordClip({ ...input(10), title, caption: title });
	const content = post.mock.calls[0][1].body.components[0].components[0].content as string;
	// An odd number of backslashes keeps the bracket literal.
	for (const [, slashes] of content.matchAll(/(\\*)[[\]]/g)) expect(slashes.length % 2).toBe(1);
	expect(content.match(/[[\]]/g)).toHaveLength(4);
});

it("treats a missing channel permission as a permanent failure", async () => {
	post.mockRejectedValue(new DiscordAPIError({ code: 50013, message: "Missing Permissions" }, 50013, 403, "POST", "/channels/x/messages", {}));
	await expect(postDiscordClip(input(10))).rejects.toMatchObject({ code: "discord_channel_unavailable", retryable: false });
});

it("lists only text and announcement channels in order", async () => {
	get.mockResolvedValue([
		{ id: "3", type: 0, name: "clips", position: 2 },
		{ id: "2", type: 2, name: "voice", position: 0 },
		{ id: "1", type: 5, name: "news", position: 1 },
	]);
	expect(await listDiscordChannels("123456789012345678")).toEqual([
		{ id: "1", name: "news", postable: true },
		{ id: "3", name: "clips", postable: true },
	]);
	expect(await listDiscordChannels("not-a-guild")).toBeNull();
});

it("offers the commands to server and user installs", () => {
	const everywhere = discordCommands.filter(({ integration_types }) => integration_types?.includes(1));
	expect(everywhere.map(({ name, type }) => [name, type])).toEqual([
		["clips", 1],
		["random", 1],
		["connect", 1],
		["overlay", 1],
		["posts", 1],
		["stats", 1],
		["help", 1],
		["Show clips", 2],
		["Random clip", 2],
		["More clips from this streamer", 3],
		["Save to playlist", 3],
	]);
	for (const command of everywhere) expect(command).toMatchObject({ integration_types: [0, 1], contexts: [0, 1, 2] });
	expect(new URL(discordServerInstallUrl()!).searchParams.get("permissions")).toBe("52224");
	const url = new URL(discordUserInstallUrl()!);
	expect(url.searchParams.get("integration_type")).toBe("1");
	expect(url.searchParams.get("scope")).toBe("applications.commands");
});

it("links to the creator's Clipify page unless it is off", async () => {
	post.mockResolvedValue({ id: "9", channel_id: "1" });
	const buttons = () =>
		post.mock.calls
			.at(-1)[1]
			.body.components[0].components.at(-1)
			.components.map((button: { label: string; url: string }) => [button.label, button.url]);
	const twitch = ["Watch on Twitch", "https://clips.twitch.tv/x"];
	const moreClipsUrl = "https://clipify.us/creators/streamer";
	await postDiscordClip({ ...input(10), moreClipsUrl });
	expect(buttons()).toEqual([twitch, ["More clips", moreClipsUrl]]);
	await postDiscordClip({ ...input(10), moreClipsUrl, style: { moreClips: false } });
	expect(buttons()).toEqual([twitch]);
	await postDiscordClip({ ...input(10), moreClipsUrl: null });
	expect(buttons()).toEqual([twitch]);
});
