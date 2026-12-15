/* istanbul ignore file */
import { after, NextRequest } from "next/server";
import crypto from "crypto";
import * as Sentry from "@sentry/nextjs";
import { handleClip, sendChatMessage, updateRedemptionStatus } from "@actions/twitch";
import { getOverlayByRewardId } from "@actions/database";
import { addVerifiedRewardClipToQueue } from "@/server/clip-queue";
import { RewardStatus, EventSubNotification, RewardRedemptionEvent, TwitchMessage } from "@types";
import { sendMessage } from "@actions/websocket";
import { handleCommand } from "@actions/commands";

import { captureUnexpectedError } from "@lib/sentryServer";
import { operationalCount } from "@lib/operationalHealth";
import { consumeAppRateLimit } from "@/server/rate-limit";

/** Chat commands only make sense live, so older ones are dropped. This is also Twitch's own replay window. */
const CHAT_MESSAGE_WINDOW_SECONDS = 10 * 60;
/** Payload Bay holds a message for up to a day while no deployment is reachable. A redemption the viewer paid points for is still handled when it arrives that late. */
const LATE_DELIVERY_WINDOW_SECONDS = 3 * 24 * 60 * 60;

/** Twitch resends a message under the same ID when it gets no answer in time, and Payload Bay delivers at least once, so a notification is handled only the first time its ID arrives. */
async function isRepeatedOrStale(messageId: string, timestamp: string, subscriptionType: string | null) {
	const window = subscriptionType === "channel.channel_points_custom_reward_redemption.add" ? LATE_DELIVERY_WINDOW_SECONDS : CHAT_MESSAGE_WINDOW_SECONDS;
	const sentAt = Date.parse(timestamp);
	if (!Number.isFinite(sentAt) || Date.now() - sentAt > window * 1000) return true;
	const first = await consumeAppRateLimit({ key: "twitch-eventsub-message", points: 1, duration: window, identifier: messageId });
	return !first.success;
}
function parseEventSub<T = Record<string, unknown>>(body: string): EventSubNotification<T> {
	return JSON.parse(body) as EventSubNotification<T>;
}

const SECRET = process.env.WEBHOOK_SECRET;

async function getRequiredHeaders(headers: Headers): Promise<{ messageId: string; timestamp: string; signature: string; messageType: string } | { error: Response }> {
	const messageId = headers.get("Twitch-Eventsub-Message-Id");
	const timestamp = headers.get("Twitch-Eventsub-Message-Timestamp");
	const signature = headers.get("Twitch-Eventsub-Message-Signature");
	const messageType = headers.get("Twitch-Eventsub-Message-Type");

	if (!messageId || !timestamp || !signature || !messageType) {
		console.warn("Missing required EventSub headers.");
		return { error: new Response("Missing required headers", { status: 400 }) };
	}

	return { messageId, timestamp, signature, messageType };
}

function isValidSignature(signature: string, timestamp: string, messageId: string, body: string) {
	const message = messageId + timestamp + body;
	const hmac = crypto.createHmac("sha256", SECRET!).update(message).digest("hex");
	const expectedSignature = `sha256=${hmac}`;

	try {
		const sigBuf = Buffer.from(signature);
		const expBuf = Buffer.from(expectedSignature);
		if (sigBuf.length !== expBuf.length) return false;
		return crypto.timingSafeEqual(sigBuf, expBuf);
	} catch {
		return false;
	}
}

async function handleRewardRedemption(notification: EventSubNotification<RewardRedemptionEvent>): Promise<Response | null> {
	const reward = notification.event;
	const input = reward.user_input;

	try {
		const overlay = await getOverlayByRewardId(reward.reward.id);

		if (overlay) {
			if (!input) {
				console.error("User input is undefined.");
				await sendChatMessage(reward.broadcaster_user_id, `@${reward.user_name} no input was provided. Points have been refunded.`);
				await updateRedemptionStatus(reward.broadcaster_user_id, reward.id, overlay.rewardId!, RewardStatus.CANCELED);
				return new Response("User input is undefined", { status: 200 });
			}

			const clip = await handleClip(input, reward.broadcaster_user_id);

			if ("errorCode" in clip && (clip.errorCode === 1 || clip.errorCode === 2)) {
				await sendChatMessage(reward.broadcaster_user_id, `@${reward.user_name} please provide a valid Twitch clip URL. Points have been refunded.`);
				await updateRedemptionStatus(reward.broadcaster_user_id, reward.id, overlay.rewardId!, RewardStatus.CANCELED);
				return new Response("Invalid Twitch clip URL", { status: 200 });
			}

			if ("errorCode" in clip && clip.errorCode === 3) {
				await sendChatMessage(reward.broadcaster_user_id, `@${reward.user_name} the requested clip could not be found. Points have been refunded.`);
				await updateRedemptionStatus(reward.broadcaster_user_id, reward.id, overlay.rewardId!, RewardStatus.CANCELED);
				return new Response("Clip not found", { status: 200 });
			}

			if ("errorCode" in clip && clip.errorCode === 4) {
				await sendChatMessage(reward.broadcaster_user_id, `@${reward.user_name} you can only use clips taken from this channel. Points have been refunded.`);
				await updateRedemptionStatus(reward.broadcaster_user_id, reward.id, overlay.rewardId!, RewardStatus.CANCELED);
				return new Response("Clip does not belong to the specified creator", { status: 200 });
			}

			if (!("errorCode" in clip)) {
				await addVerifiedRewardClipToQueue(overlay.id, clip.id);
				await sendMessage("new_clip_redemption", { clipId: clip.id }, overlay.ownerId);

				await sendChatMessage(reward.broadcaster_user_id, `@${reward.user_name} your clip (${clip.title}) has been added to the queue!`);
				await updateRedemptionStatus(reward.broadcaster_user_id, reward.id, overlay.rewardId!, RewardStatus.FULFILLED);
			}
		}
	} catch (error) {
		captureUnexpectedError(error, "twitch-eventsub", "reward-redemption");
		Sentry.logger.error("EventSub reward redemption failed", { component: "twitch-eventsub" });
		operationalCount("clipify.eventsub.failures", 1, { operation: "reward-redemption" });
	}

	return null;
}

async function handleNotification(bodyText: string): Promise<Response | null> {
	const notification = parseEventSub<Record<string, unknown>>(bodyText);
	operationalCount("clipify.eventsub.notifications", 1, { subscription_type: notification.subscription.type });

	switch (notification.subscription.type) {
		case "channel.chat.message": {
			const event = notification.event as TwitchMessage;
			after(async () => {
				try {
					await Sentry.startSpan({ name: "Handle Twitch chat command", op: "task" }, () => handleCommand(event));
				} catch (error) {
					captureUnexpectedError(error, "twitch-eventsub", "chat-command");
					Sentry.logger.error("EventSub chat command failed", { component: "twitch-eventsub" });
					operationalCount("clipify.eventsub.failures", 1, { operation: "chat-command" });
				}
			});
			break;
		}

		case "channel.channel_points_custom_reward_redemption.add": {
			const rewardNotif = notification as EventSubNotification<RewardRedemptionEvent>;
			const res = await Sentry.startSpan({ name: "Handle Twitch reward redemption", op: "task" }, () => handleRewardRedemption(rewardNotif));
			if (res) return res;
			break;
		}
	}

	return null;
}

export async function POST(request: NextRequest) {
	if (!SECRET) {
		console.error("Webhook secret is not configured.");
		return new Response("Webhook secret not configured", { status: 500 });
	}

	const headersResult = await getRequiredHeaders(request.headers);
	if ("error" in headersResult) return headersResult.error;

	const { messageId, timestamp, signature, messageType } = headersResult;

	const body = await request.text();

	if (!isValidSignature(signature, timestamp, messageId, body)) {
		console.warn("Invalid EventSub signature.");
		return new Response("Invalid signature", { status: 403 });
	}

	switch (messageType) {
		case "notification": {
			if (await isRepeatedOrStale(messageId, timestamp, request.headers.get("Twitch-Eventsub-Subscription-Type"))) {
				operationalCount("clipify.eventsub.duplicates", 1);
				return new Response(null, { status: 204 });
			}
			try {
				const notifResponse = await handleNotification(body);
				if (notifResponse) return notifResponse;
				return new Response(null, { status: 204 });
			} catch (error) {
				if (error instanceof SyntaxError) {
					console.error("Invalid EventSub notification payload");
					return new Response("Invalid JSON payload", { status: 400 });
				}
				captureUnexpectedError(error, "twitch-eventsub", "notification");
				Sentry.logger.error("EventSub notification failed", { component: "twitch-eventsub" });
				operationalCount("clipify.eventsub.failures", 1, { operation: "notification" });
				return new Response(null, { status: 204 });
			}
		}
		case "webhook_callback_verification": {
			let challenge: string | undefined;
			try {
				challenge = JSON.parse(body).challenge as string | undefined;
			} catch {
				console.error("Invalid EventSub callback verification payload");
				return new Response("Invalid JSON payload", { status: 400 });
			}
			return new Response(challenge, {
				status: 200,
				headers: { "Content-Type": "text/plain" },
			});
		}
		case "revocation": {
			let notification: { subscription?: { type?: string; status?: string; condition?: unknown } };
			try {
				notification = JSON.parse(body) as { subscription?: { type?: string; status?: string; condition?: unknown } };
			} catch {
				console.error("Invalid EventSub revocation payload");
				return new Response("Invalid JSON payload", { status: 400 });
			}

			console.log(`${notification.subscription?.type} notifications revoked!`);
			Sentry.logger.warn("EventSub subscription revoked", {
				subscription_type: notification.subscription?.type ?? "unknown",
				status: notification.subscription?.status ?? "unknown",
				component: "twitch-eventsub",
			});
			console.log(`reason: ${notification.subscription?.status}`);
			console.log(`condition: ${JSON.stringify(notification.subscription?.condition, null, 4)}`);

			return new Response(null, { status: 204 });
		}
		default: {
			console.log(`Unhandled message type: ${messageType}`);
			return new Response("Unhandled message type", { status: 200 });
		}
	}
}
