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
jest.mock("@/server/autopost/connections", () => ({ withAutopostConnection: (_creator: string, _connection: string, _signal: AbortSignal, run: (account: { accessToken: string }) => unknown) => run({ accessToken: "token" }) }));
import { GET } from "@/app/api/automations/videos/[token]/route";
import { publishAutopost } from "@/server/autopost/publishers";

const publish = (externalId: string | null = null) => publishAutopost({ creatorId: "creator", provider: "tiktok", connectionId: "connection", runnerConnectionId: null, target: null, privacy: "public" }, { id: "post", title: "", caption: "Clip", clipUrl: "https://clips.twitch.tv/x", options: { privacyLevel: "SELF_ONLY", disableComment: true, disableDuet: true, disableStitch: true }, externalId }, async () => ({ bytes: new Uint8Array(4), mimeType: "video/mp4" }), new AbortController().signal);

it.each([
	["unaudited_client_can_only_post_to_private_accounts", "tiktok_private_account_required"],
	["reached_active_user_cap", "tiktok_user_cap"],
	["something_new", "tiktok_permission_denied"],
])("explains the TikTok refusal %s", async (code, expected) => {
	const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: {}, error: { code, message: "" } }, { status: 403 }));
	try {
		await expect(publish()).rejects.toMatchObject({ code: expected, retryable: false });
	} finally {
		fetch.mockRestore();
	}
});

it("reads a refusal that TikTok sends with a successful status", async () => {
	const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: {}, error: { code: "access_token_invalid", message: "" } }));
	try {
		await expect(publish()).rejects.toMatchObject({ code: "tiktok_reconnect_required", retryable: false });
	} finally {
		fetch.mockRestore();
	}
});

it("links to the exact video although its ID is larger than a safe number", async () => {
	const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response('{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7512345678901234567]},"error":{"code":"ok"}}'));
	try {
		await expect(publish("publish-1")).resolves.toEqual({ status: "posted", externalId: "publish-1", externalUrl: "https://www.tiktok.com/@/video/7512345678901234567" });
	} finally {
		fetch.mockRestore();
	}
});

describe("in production", () => {
	const environment = process.env.APP_ENV;
	beforeEach(() => void (process.env.APP_ENV = "production"));
	afterEach(() => {
		if (environment === undefined) delete process.env.APP_ENV;
		else process.env.APP_ENV = environment;
		jest.restoreAllMocks();
	});
	const collect = (url: string) => GET(new Request(url), { params: Promise.resolve({ token: url.split("/").pop()! }) });
	const source = (init?: RequestInit) => JSON.parse(String(init?.body)).source_info as { source: string; video_url: string };

	it("lets TikTok collect the video and takes it down afterwards", async () => {
		let status = "PROCESSING_DOWNLOAD";
		const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async (url) => (String(url).includes("/status/") ? Response.json({ data: { status }, error: { code: "ok" } }) : Response.json({ data: { publish_id: "publish-2" }, error: { code: "ok" } })));
		await expect(publish()).resolves.toEqual({ status: "processing", externalId: "publish-2" });
		expect(fetch).toHaveBeenCalledTimes(1);
		const { video_url: url, ...rest } = source(fetch.mock.calls[0][1]);
		expect(rest).toEqual({ source: "PULL_FROM_URL" });
		await publish("publish-2");
		expect((await collect(url)).status).toBe(200);
		status = "PROCESSING_UPLOAD";
		await publish("publish-2");
		expect((await collect(url)).status).toBe(404);
	});

	it("takes the video down when TikTok refuses the post", async () => {
		const fetch = jest.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ data: {}, error: { code: "url_ownership_unverified", message: "" } }, { status: 403 }));
		await expect(publish()).rejects.toMatchObject({ code: "tiktok_domain_unverified", retryable: false });
		expect((await collect(source(fetch.mock.calls[0][1]).video_url)).status).toBe(404);
	});

	it("does not post again on its own when the answer got lost after TikTok started the download", async () => {
		jest.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
			await collect(source(init).video_url);
			throw new TypeError("network");
		});
		await expect(publish()).rejects.toMatchObject({ code: "interrupted", retryable: false });
	});
});
