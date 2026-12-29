/** @jest-environment node */
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ db: {} }));
jest.mock("@/server/runner/provider-connections", () => ({ withStreamingConnection: jest.fn() }));
jest.mock("@/server/autopost/render", () => ({
	AutopostError: class extends Error {
		constructor(
			readonly code: string,
			readonly retryable = true,
		) {
			super(code);
		}
	},
}));
jest.mock("@/server/autopost/discord", () => ({ postDiscordClip: jest.fn() }));
jest.mock("@/server/autopost/connections", () => ({ withAutopostConnection: (_creator: string, _connection: string, _signal: AbortSignal, run: (account: { accessToken: string; externalId: string }) => unknown) => run({ accessToken: "token", externalId: "178" }) }));
import { GET } from "@/app/api/automations/videos/[token]/route";
import { publishAutopost } from "@/server/autopost/publishers";

const publish = (externalId: string | null = null) => publishAutopost({ creatorId: "creator", provider: "instagram", connectionId: "connection", runnerConnectionId: null, target: null, privacy: "public" }, { id: "post", title: "", caption: "Clip", clipUrl: "https://clips.twitch.tv/x", options: {}, externalId }, async () => ({ bytes: new Uint8Array(4), mimeType: "video/mp4" }), new AbortController().signal);
const collect = (url: string) => GET(new Request(url), { params: Promise.resolve({ token: url.split("/").pop()! }) });
const answers = (...list: (() => Response)[]) =>
	jest.spyOn(globalThis, "fetch").mockImplementation(async () => {
		const next = list.shift();
		if (!next) throw new Error("Unexpected request");
		return next();
	});
const ok = (body: unknown) => () => Response.json(body);
const refused = (code: number) => () => Response.json({ error: { message: "", code } }, { status: 400 });
afterEach(() => jest.restoreAllMocks());

it("lets Instagram collect the video, publishes it once it is ready and takes it down", async () => {
	const fetch = answers(ok({ id: "555" }), ok({ status_code: "IN_PROGRESS" }), ok({ status_code: "FINISHED" }), ok({ id: "777" }), ok({ permalink: "https://www.instagram.com/reel/abc/" }));
	await expect(publish()).resolves.toEqual({ status: "processing", externalId: "555" });
	const { video_url: url, ...fields } = Object.fromEntries(fetch.mock.calls[0][1]!.body as URLSearchParams);
	expect(fields).toEqual({ media_type: "REELS", caption: "Clip", share_to_feed: "true" });
	await expect(publish("555")).resolves.toEqual({ status: "processing", externalId: "555" });
	expect((await collect(url)).status).toBe(200);
	await expect(publish("555")).resolves.toEqual({ status: "posted", externalId: "777", externalUrl: "https://www.instagram.com/reel/abc/" });
	expect(String(fetch.mock.calls[3][0])).toMatch(/\/178\/media_publish$/);
	expect((await collect(url)).status).toBe(404);
});

it("does not publish twice when an answer got lost", async () => {
	const fetch = answers(ok({ status_code: "PUBLISHED" }));
	await expect(publish("555")).resolves.toEqual({ status: "posted", externalId: "555", externalUrl: null });
	expect(fetch).toHaveBeenCalledTimes(1);
});

it("counts a Reel as posted when only its link is missing", async () => {
	answers(ok({ status_code: "FINISHED" }), ok({ id: "777" }));
	await expect(publish("555")).resolves.toEqual({ status: "posted", externalId: "777", externalUrl: null });
});

it("waits when Instagram is not ready to publish yet", async () => {
	answers(ok({ status_code: "FINISHED" }), refused(9007));
	await expect(publish("555")).resolves.toEqual({ status: "processing", externalId: "555" });
});

it.each([
	[190, "instagram_reconnect_required", false],
	[10, "instagram_permission_denied", false],
	[9, "instagram_post_limit", false],
	[4, "instagram_rate_limited", true],
	[9004, "instagram_unavailable", true],
	[100, "instagram_rejected", false],
])("explains the Instagram error %s and takes the video down", async (code, expected, retryable) => {
	const fetch = answers(refused(code));
	await expect(publish()).rejects.toMatchObject({ code: expected, retryable });
	expect((await collect((fetch.mock.calls[0][1]!.body as URLSearchParams).get("video_url")!)).status).toBe(404);
});

it.each(["ERROR", "EXPIRED"])("reports a video Instagram could not process (%s)", async (status) => {
	answers(ok({ status_code: status }));
	await expect(publish("555")).rejects.toMatchObject({ code: "instagram_processing_failed", retryable: false });
});
