import { recordPlayerRuntime } from "@/server/resources/player-runtime";
import "server-only";
import { revalidateOverlaySource } from "@/server/resources/overlay-source-runtime";

import jwt from "jsonwebtoken";
import { WebSocket } from "ws";
import { getOverlayBySecret, getOverlayOwnerPlanPublic, getOverlayPublic, touchOverlay } from "@actions/database";
import { RawData } from "ws";
import { ownerSubscribers, overlaySubscribers, addSubscriber, removeSubscriber } from "@store/overlaySubscribers";
import { Plan } from "@types";
import { hasCurrentControllerAccess, type ControllerIdentity } from "@/server/controller-access";
import { recordOverlayStateUpdate, recordWebSocketRejected, recordWebSocketSubscribed } from "@lib/operationalHealth";

type ControllerTokenPayload = {
	overlayId: string;
	authUserId: string;
	sessionId: string;
	iat?: number;
	exp?: number;
};

export async function revalidateController(client: WebSocket) {
	let allowed = false;
	try {
		allowed = !!client.ownerId && !!client.controllerIdentity && (await hasCurrentControllerAccess(client.ownerId, client.controllerIdentity));
	} catch {
		allowed = false;
	}
	if (!allowed) {
		client.close(4002);
		return false;
	}
	return true;
}

async function broadcastToClients(type: string, data: object, clients: Set<WebSocket> | undefined, except?: WebSocket) {
	if (!clients) return;
	const message = JSON.stringify({ type, data });
	await Promise.all(
		[...clients].map(async (client) => {
			if (client === except) return;
			if (client.readyState !== WebSocket.OPEN) return;
			if (client.role === "controller" && !(await revalidateController(client))) return;
			if (client.readyState === WebSocket.OPEN) client.send(message);
		}),
	);
}

export async function handleMessage(buffer: RawData, client: WebSocket) {
	const message = buffer.toString("utf8").trim();

	let parsedMessage: unknown;
	try {
		parsedMessage = JSON.parse(message);
	} catch (error) {
		console.error("Failed to parse WebSocket message:", error);
		recordWebSocketRejected("invalid_message");
		client.close(4003);
		return;
	}

	if (!parsedMessage || typeof parsedMessage !== "object") {
		recordWebSocketRejected("invalid_message");
		client.close(4003);
		return;
	}

	const messageObj = parsedMessage as Record<string, unknown>;

	switch (messageObj.type) {
		case "subscribe": {
			const payload = messageObj.data as { overlayId?: string; secret?: string; controllerToken?: string; role?: unknown } | string;
			/* istanbul ignore next */
			const overlayId = typeof payload === "string" ? payload : payload?.overlayId;
			/* istanbul ignore next */
			const secret = typeof payload === "string" ? undefined : payload?.secret;
			const controllerToken = typeof payload === "string" ? undefined : payload?.controllerToken;
			const requestedRole = typeof payload === "string" ? undefined : payload?.role;

			if (requestedRole !== undefined && requestedRole !== "overlay" && requestedRole !== "controller") {
				recordWebSocketRejected("invalid_subscription");
				client.close(4003);
				return;
			}

			const role = typeof payload === "string" ? "overlay" : (requestedRole ?? "overlay");

			if (!overlayId) {
				recordWebSocketRejected("invalid_subscription");
				client.close(4002);
				return;
			}

			let overlay: Awaited<ReturnType<typeof getOverlayBySecret>> | null = null;
			let controllerIdentity: ControllerIdentity | undefined;
			if (role === "controller") {
				if (!controllerToken) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				let decoded: ControllerTokenPayload | null = null;
				try {
					decoded = jwt.verify(controllerToken, process.env.JWT_SECRET!, {
						algorithms: ["HS256"],
						issuer: "clipify-controller",
					}) as ControllerTokenPayload;
				} catch {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				if (!decoded?.overlayId || decoded.overlayId !== overlayId || !decoded.authUserId || !decoded.sessionId || !decoded.exp) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				overlay = await getOverlayPublic(overlayId).catch(() => null);
				if (!overlay) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				const ownerPlan = await getOverlayOwnerPlanPublic(overlay.id).catch(() => null);
				if (ownerPlan !== Plan.Pro) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				controllerIdentity = { authUserId: decoded.authUserId, sessionId: decoded.sessionId, expiresAt: decoded.exp * 1000 };
				if (!(await hasCurrentControllerAccess(overlay.ownerId, controllerIdentity))) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
			} else {
				if (!secret) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
				/* istanbul ignore next */
				overlay = await getOverlayBySecret(overlayId, secret).catch(() => null);
				if (!overlay) {
					recordWebSocketRejected("unauthorized");
					client.close(4002);
					return;
				}
			}

			if (role === "overlay" && overlay.status === "paused") {
				client.close(4002);
				return;
			}
			if (client.ownerId && client.overlayId) removeSubscriber(client.ownerId, client.overlayId, client);
			client.sourceActive = undefined;
			client.ownerId = overlay.ownerId;
			client.overlayId = overlay.id;
			client.role = role;
			client.sourceSecret = role === "overlay" ? secret : undefined;
			client.controllerIdentity = controllerIdentity;
			clearTimeout(client.subscribeDeadline);
			addSubscriber(overlay.ownerId, overlay.id, client);
			recordWebSocketSubscribed(client, overlay.id, overlay.ownerId, role);

			client.send(`subscribed ${overlay.id}`);
			return;
		}
		case "source_activity": {
			if (!client.overlayId || !client.ownerId || client.role !== "overlay" || !overlaySubscribers.get(client.overlayId)?.has(client)) {
				client.close(4002);
				return;
			}
			const payload = messageObj.data as { active?: unknown } | undefined;
			if (typeof payload?.active !== "boolean") {
				client.close(4003);
				return;
			}
			// Revalidate before restoring presence after independently committed policy changes.
			if (!(await revalidateOverlaySource(client))) return;
			client.sourceActive = payload.active;
			// Persist OBS presence so every instance's crawler sees this creator as active (writes are throttled in SQL).
			if (payload.active) await touchOverlay(client.overlayId).catch(() => undefined);
			return;
		}
		case "command": {
			if (!client.overlayId || !client.ownerId || client.role !== "controller") {
				client.close(4002);
				return;
			}
			if (!(await revalidateController(client))) return;
			const payload = messageObj.data as { name?: string; data?: unknown; overlayId?: string } | undefined;
			const name = payload?.name;
			if (!name || typeof name !== "string") {
				client.close(4003);
				return;
			}
			const targetOverlayId = payload?.overlayId && payload.overlayId === client.overlayId ? payload.overlayId : client.overlayId;
			await broadcastToClients("command", { name, data: payload?.data ?? null }, overlaySubscribers.get(targetOverlayId));
			return;
		}
		case "state_update": {
			if (!client.overlayId || client.role !== "overlay") {
				client.close(4002);
				return;
			}
			const payload = messageObj.data;
			if (!payload || typeof payload !== "object") {
				client.close(4003);
				return;
			}
			if (!(await revalidateOverlaySource(client))) return;
			const statePayload = payload as Record<string, unknown>;
			recordOverlayStateUpdate(client, statePayload);
			recordPlayerRuntime(client.overlayId, statePayload);
			if (statePayload.kind === "playback_issue") {
				console.warn("Overlay playback issue", {
					...statePayload,
					overlayId: client.overlayId,
					ownerId: client.ownerId,
				});
			}
			await broadcastToClients("overlay_state", payload as object, overlaySubscribers.get(client.overlayId), client);
			return;
		}
		default:
			client.close(4003);
			return;
	}
}

export async function sendMessage(type: string, data: object, broadcasterId?: string, overlayId?: string) {
	if (overlayId) {
		const clients = overlaySubscribers.get(overlayId);
		/* istanbul ignore next */
		await broadcastToClients(type, data, clients);
		return;
	}
	if (broadcasterId) {
		const clients = ownerSubscribers.get(broadcasterId);
		/* istanbul ignore next */
		await broadcastToClients(type, data, clients);
	} else {
		for (const clients of overlaySubscribers.values()) {
			await broadcastToClients(type, data, clients);
		}
	}
}
