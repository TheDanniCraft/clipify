"use server";

import type { TrustedCreatorPrincipal } from "@/auth/authorize-operation";
import { toPublicResourceError } from "@/server/resources/errors";
import { captureUnexpectedError } from "@lib/sentryServer";

/** Every action re-verifies the session; expected denials become typed results, not incidents. */
async function automationAction<T>(operation: string, run: (principal: TrustedCreatorPrincipal) => Promise<T>) {
	try {
		const { getVerifiedSessionPrincipal } = await import("@/auth/session-principal");
		const principal = await getVerifiedSessionPrincipal();
		if (!principal) return { success: false as const, error: "Sign in again to manage automations.", code: "ACCESS_DENIED" as const };
		return await run(principal);
	} catch (cause) {
		const error = toPublicResourceError(cause instanceof Error && cause.message === "AUTHENTICATION_REQUIRED" ? new Error("ACCESS_DENIED") : cause);
		if (error.code === "SERVICE_UNAVAILABLE") captureUnexpectedError(new Error("Automation operation failed"), "automation-actions", operation);
		return { success: false as const, error: error.message, code: error.code };
	}
}

const manage = () => import("@/server/autopost/manage");

export async function getAutopostOverview(ownerId: string) {
	return automationAction("read-overview", async (principal) => (await manage()).readAutopostOverview(principal, ownerId));
}
export async function saveAutopostSettingsAction(input: unknown) {
	return automationAction("save-settings", async (principal) => (await manage()).saveAutopostSettings(principal, input));
}
export async function saveAutopostDestinationAction(input: unknown) {
	return automationAction("save-destination", async (principal) => (await manage()).saveAutopostDestination(principal, input));
}
export async function removeAutopostDestinationAction(input: unknown) {
	return automationAction("remove-destination", async (principal) => (await manage()).removeAutopostDestination(principal, input));
}
export async function disconnectAutopostConnectionAction(input: unknown) {
	return automationAction("disconnect-account", async (principal) => (await manage()).disconnectAutopostConnection(principal, input));
}
export async function listAutopostDiscordChannelsAction(input: unknown) {
	return automationAction("list-discord-channels", async (principal) => (await manage()).listAutopostDiscordChannels(principal, input));
}
export async function readTikTokApprovalInfoAction(input: unknown) {
	return automationAction("tiktok-creator-info", async (principal) => (await manage()).readTikTokApprovalInfo(principal, input));
}
export async function approveAutopostPostAction(input: unknown) {
	return automationAction("approve-post", async (principal) => (await manage()).approveAutopostPost(principal, input));
}
export async function updateAutopostPostsAction(input: unknown) {
	return automationAction("update-posts", async (principal) => (await manage()).updateAutopostPosts(principal, input));
}
export async function connectAutopostAccountAction(input: unknown) {
	return automationAction("connect-account", async (principal) => (await import("@/server/autopost/oauth")).beginAutopostConnection(principal, input));
}
