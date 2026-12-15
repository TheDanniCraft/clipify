/** @jest-environment node */

import crypto from "crypto";

const handleClip = jest.fn();
const sendChatMessage = jest.fn();
const updateRedemptionStatus = jest.fn();
const addToClipQueue = jest.fn();
const getOverlayByRewardId = jest.fn();
const sendMessage = jest.fn();
const handleCommand = jest.fn();
const afterCallbacks: Array<() => void | Promise<void>> = [];

const captureUnexpectedError = jest.fn();
const sentryLoggerError = jest.fn();
const sentryLoggerWarn = jest.fn();
const sentryMetricCount = jest.fn();

jest.mock("@lib/sentryServer", () => ({
	captureUnexpectedError: (...args: unknown[]) => captureUnexpectedError(...args),
}));

jest.mock("@sentry/nextjs", () => ({
	startSpan: (options: unknown, callback: () => unknown) => {
		void options;
		return callback();
	},
	logger: { error: (...args: unknown[]) => sentryLoggerError(...args), warn: (...args: unknown[]) => sentryLoggerWarn(...args) },
	metrics: { count: (...args: unknown[]) => sentryMetricCount(...args) },
}));

jest.mock("next/server", () => ({
	after: (callback: () => void | Promise<void>) => afterCallbacks.push(callback),
}));

jest.mock("@actions/twitch", () => ({
	handleClip: (...args: unknown[]) => handleClip(...args),
	sendChatMessage: (...args: unknown[]) => sendChatMessage(...args),
	updateRedemptionStatus: (...args: unknown[]) => updateRedemptionStatus(...args),
}));

jest.mock("@actions/database", () => ({
	getOverlayByRewardId: (...args: unknown[]) => getOverlayByRewardId(...args),
}));

jest.mock("@/server/clip-queue", () => ({ addVerifiedRewardClipToQueue: (...args: unknown[]) => addToClipQueue(...args) }));

jest.mock("@actions/websocket", () => ({
	sendMessage: (...args: unknown[]) => sendMessage(...args),
}));

jest.mock("@actions/commands", () => ({
	handleCommand: (...args: unknown[]) => handleCommand(...args),
}));

async function runAfterCallbacks() {
	await Promise.all(afterCallbacks.splice(0).map((callback) => callback()));
}

function signBody(secret: string, messageId: string, timestamp: string, body: string) {
	const digest = crypto
		.createHmac("sha256", secret)
		.update(messageId + timestamp + body)
		.digest("hex");
	return `sha256=${digest}`;
}

function createSignedRequest(secret: string, messageType: string, body: string, { messageId = crypto.randomUUID(), timestamp = new Date().toISOString(), subscriptionType }: { messageId?: string; timestamp?: string; subscriptionType?: string } = {}) {
	const signature = signBody(secret, messageId, timestamp, body);
	const headers = new Headers({
		"Twitch-Eventsub-Message-Id": messageId,
		"Twitch-Eventsub-Message-Timestamp": timestamp,
		"Twitch-Eventsub-Message-Signature": signature,
		"Twitch-Eventsub-Message-Type": messageType,
		...(subscriptionType ? { "Twitch-Eventsub-Subscription-Type": subscriptionType } : {}),
	});
	return new Request("http://localhost/eventsub", { method: "POST", headers, body });
}

async function loadRoute(secret?: string) {
	jest.resetModules();
	if (secret == null) delete process.env.WEBHOOK_SECRET;
	else process.env.WEBHOOK_SECRET = secret;
	return import("@/app/eventsub/route");
}

describe("app/eventsub route", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		afterCallbacks.length = 0;
	});

	it("returns 500 when webhook secret is missing", async () => {
		const { POST } = await loadRoute(undefined);
		const req = new Request("http://localhost/eventsub", { method: "POST", body: "{}" });
		const res = await POST(req as never);
		expect(res.status).toBe(500);
	});

	it("returns 400 when required headers are missing", async () => {
		const { POST } = await loadRoute("secret");
		const req = new Request("http://localhost/eventsub", { method: "POST", body: "{}" });
		const res = await POST(req as never);
		expect(res.status).toBe(400);
	});

	it("returns 403 for invalid signature", async () => {
		const { POST } = await loadRoute("secret");
		const headers = new Headers({
			"Twitch-Eventsub-Message-Id": "msg-1",
			"Twitch-Eventsub-Message-Timestamp": "2026-03-09T10:00:00.000Z",
			"Twitch-Eventsub-Message-Signature": "sha256=invalid",
			"Twitch-Eventsub-Message-Type": "notification",
		});
		const req = new Request("http://localhost/eventsub", { method: "POST", headers, body: "{}" });
		const res = await POST(req as never);
		expect(res.status).toBe(403);
	});

	it("handles a notification only the first time its message ID arrives", async () => {
		const { POST } = await loadRoute("secret");
		const body = JSON.stringify({ subscription: { type: "channel.chat.message" }, event: { message: { text: "!help", fragments: [{ type: "text", text: "!help" }] } } });
		const messageId = crypto.randomUUID();

		expect((await POST(createSignedRequest("secret", "notification", body, { messageId }) as never)).status).toBe(204);
		expect((await POST(createSignedRequest("secret", "notification", body, { messageId }) as never)).status).toBe(204);
		await runAfterCallbacks();

		expect(handleCommand).toHaveBeenCalledTimes(1);
	});

	it("ignores a notification sent more than ten minutes ago", async () => {
		const { POST } = await loadRoute("secret");
		const body = JSON.stringify({ subscription: { type: "channel.chat.message" }, event: { message: { text: "!help", fragments: [{ type: "text", text: "!help" }] } } });
		const timestamp = new Date(Date.now() - 11 * 60 * 1000).toISOString();

		const res = await POST(createSignedRequest("secret", "notification", body, { timestamp, subscriptionType: "channel.chat.message" }) as never);
		await runAfterCallbacks();

		expect(res.status).toBe(204);
		expect(handleCommand).not.toHaveBeenCalled();
	});

	it("still handles a channel point redemption that Payload Bay delivers hours later, but not after three days", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", rewardId: "reward-1" });
		handleClip.mockResolvedValue({ id: "clip-late", title: "Late clip" });
		const subscriptionType = "channel.channel_points_custom_reward_redemption.add";
		const body = JSON.stringify({ subscription: { type: subscriptionType }, event: { id: "redemption-late", broadcaster_user_id: "owner-1", user_name: "viewer", user_input: "https://clips.twitch.tv/clip", reward: { id: "reward-1" } } });

		const hoursLate = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
		expect((await POST(createSignedRequest("secret", "notification", body, { timestamp: hoursLate, subscriptionType }) as never)).status).toBe(204);
		expect(addToClipQueue).toHaveBeenCalledWith("overlay-1", "clip-late");

		addToClipQueue.mockClear();
		const daysLate = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
		expect((await POST(createSignedRequest("secret", "notification", body, { timestamp: daysLate, subscriptionType }) as never)).status).toBe(204);
		expect(addToClipQueue).not.toHaveBeenCalled();
	});

	it("returns 403 when signature parsing throws internally", async () => {
		const { POST } = await loadRoute("secret");
		const realBufferFrom = Buffer.from.bind(Buffer);
		const fromSpy = jest.spyOn(Buffer, "from").mockImplementation(((...args: unknown[]) => {
			const value = args[0];
			if (typeof value === "string" && value.startsWith("sha256=")) {
				throw new Error("buffer parse failed");
			}
			return realBufferFrom(...(args as Parameters<typeof Buffer.from>));
		}) as typeof Buffer.from);

		try {
			const req = createSignedRequest("secret", "notification", "{}");
			const res = await POST(req as never);
			expect(res.status).toBe(403);
		} finally {
			fromSpy.mockRestore();
		}
	});

	it("responds to callback verification challenges", async () => {
		const { POST } = await loadRoute("secret");
		const body = JSON.stringify({ challenge: "verify-me" });
		const req = createSignedRequest("secret", "webhook_callback_verification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(200);
		await expect(res.text()).resolves.toBe("verify-me");
	});

	it("returns 400 for malformed notification payload JSON", async () => {
		const { POST } = await loadRoute("secret");
		const req = createSignedRequest("secret", "notification", "{");
		const res = await POST(req as never);

		expect(res.status).toBe(400);
		await expect(res.text()).resolves.toBe("Invalid JSON payload");
	});

	it("returns 400 for malformed callback verification payload JSON", async () => {
		const { POST } = await loadRoute("secret");
		const req = createSignedRequest("secret", "webhook_callback_verification", "{");
		const res = await POST(req as never);

		expect(res.status).toBe(400);
		await expect(res.text()).resolves.toBe("Invalid JSON payload");
	});

	it("returns 400 for malformed revocation payload JSON", async () => {
		const { POST } = await loadRoute("secret");
		const req = createSignedRequest("secret", "revocation", "{");
		const res = await POST(req as never);

		expect(res.status).toBe(400);
		await expect(res.text()).resolves.toBe("Invalid JSON payload");
	});

	it("acknowledges chat messages before running centralized command handling", async () => {
		const { POST } = await loadRoute("secret");

		const body = JSON.stringify({
			subscription: { type: "channel.chat.message" },
			event: { message: { text: "!help", fragments: [{ type: "text", text: "!help" }] } },
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(204);
		expect(handleCommand).not.toHaveBeenCalled();

		await runAfterCallbacks();
		expect(handleCommand).toHaveBeenCalledTimes(1);
	});

	it("reports deferred chat-command failures without changing the acknowledgement", async () => {
		const { POST } = await loadRoute("secret");
		const error = new Error("command failed");
		handleCommand.mockRejectedValue(error);
		const plainBody = JSON.stringify({
			subscription: { type: "channel.chat.message" },
			event: { message: { text: "hello", fragments: [{ type: "text", text: "hello" }] } },
		});
		const plainReq = createSignedRequest("secret", "notification", plainBody);
		const plainRes = await POST(plainReq as never);
		expect(plainRes.status).toBe(204);

		await runAfterCallbacks();
		expect(captureUnexpectedError).toHaveBeenCalledWith(error, "twitch-eventsub", "chat-command");
	});

	it("cancels reward redemption when user input is missing", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", rewardId: "reward-1" });

		const body = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-1",
				broadcaster_user_id: "owner-1",
				user_name: "viewer1",
				reward: { id: "reward-1" },
			},
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(200);
		expect(updateRedemptionStatus).toHaveBeenCalled();
		expect(sendChatMessage).toHaveBeenCalled();
	});

	it("cancels reward redemption when clip handler reports invalid URL", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", rewardId: "reward-1" });
		handleClip.mockResolvedValue({ errorCode: 1 });

		const body = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-2",
				broadcaster_user_id: "owner-1",
				user_name: "viewer2",
				user_input: "bad-url",
				reward: { id: "reward-1" },
			},
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(200);
		expect(updateRedemptionStatus).toHaveBeenCalled();
	});

	it("cancels reward redemption for missing and wrong-channel clips", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", rewardId: "reward-1" });

		handleClip.mockResolvedValueOnce({ errorCode: 3 });
		const missingBody = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-3a",
				broadcaster_user_id: "owner-1",
				user_name: "viewer3a",
				user_input: "https://clips.twitch.tv/missing",
				reward: { id: "reward-1" },
			},
		});
		const missingReq = createSignedRequest("secret", "notification", missingBody);
		const missingRes = await POST(missingReq as never);
		expect(missingRes.status).toBe(200);
		expect(sendChatMessage).toHaveBeenCalledWith("owner-1", expect.stringContaining("requested clip could not be found"));

		handleClip.mockResolvedValueOnce({ errorCode: 4 });
		const wrongChannelBody = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-3b",
				broadcaster_user_id: "owner-1",
				user_name: "viewer3b",
				user_input: "https://clips.twitch.tv/other",
				reward: { id: "reward-1" },
			},
		});
		const wrongChannelReq = createSignedRequest("secret", "notification", wrongChannelBody);
		const wrongChannelRes = await POST(wrongChannelReq as never);
		expect(wrongChannelRes.status).toBe(200);
		expect(sendChatMessage).toHaveBeenCalledWith("owner-1", expect.stringContaining("only use clips taken from this channel"));
		expect(updateRedemptionStatus).toHaveBeenCalledTimes(2);
	});

	it("returns 204 when reward redemption cannot be matched to an overlay", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue(null);

		const body = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-miss",
				broadcaster_user_id: "owner-1",
				user_name: "viewer4",
				user_input: "https://clips.twitch.tv/clip",
				reward: { id: "reward-missing" },
			},
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(204);
		expect(addToClipQueue).not.toHaveBeenCalled();
		expect(updateRedemptionStatus).not.toHaveBeenCalled();
	});

	it("swallows reward-processing exceptions and keeps webhook successful", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockRejectedValue(new Error("database unavailable"));

		const body = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-err",
				broadcaster_user_id: "owner-1",
				user_name: "viewer5",
				user_input: "https://clips.twitch.tv/clip",
				reward: { id: "reward-1" },
			},
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(204);
	});

	it("queues valid reward redemption clips and fulfills redemption", async () => {
		const { POST } = await loadRoute("secret");
		getOverlayByRewardId.mockResolvedValue({ id: "overlay-1", ownerId: "owner-1", rewardId: "reward-1" });
		handleClip.mockResolvedValue({ id: "clip-9", title: "Great clip" });

		const body = JSON.stringify({
			subscription: { type: "channel.channel_points_custom_reward_redemption.add" },
			event: {
				id: "redemption-3",
				broadcaster_user_id: "owner-1",
				user_name: "viewer3",
				user_input: "https://clips.twitch.tv/clip",
				reward: { id: "reward-1" },
			},
		});

		const req = createSignedRequest("secret", "notification", body);
		const res = await POST(req as never);
		expect(res.status).toBe(204);
		expect(addToClipQueue).toHaveBeenCalledWith("overlay-1", "clip-9");
		expect(sendMessage).toHaveBeenCalledWith("new_clip_redemption", { clipId: "clip-9" }, "owner-1");
		expect(updateRedemptionStatus).toHaveBeenCalled();
	});

	it("handles revocation and unknown message types", async () => {
		const { POST } = await loadRoute("secret");
		const revocationBody = JSON.stringify({
			subscription: { type: "channel.chat.message", status: "authorization_revoked", condition: { broadcaster_user_id: "1" } },
		});
		const revocationReq = createSignedRequest("secret", "revocation", revocationBody);
		const revocationRes = await POST(revocationReq as never);
		expect(revocationRes.status).toBe(204);

		const unknownReq = createSignedRequest("secret", "unknown-type", "{}");
		const unknownRes = await POST(unknownReq as never);
		expect(unknownRes.status).toBe(200);
	});
});
