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
