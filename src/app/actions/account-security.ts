"use server";

import { headers } from "next/headers";
import { APIError } from "better-auth/api";
import { auth } from "@/auth/config";
import { approveEmailRefresh } from "@/auth/providers/twitch-email-refresh";
import { isPrimaryTwitchAccount } from "@/server/primary-twitch-account";

const FRESH_SESSION_MS = 5 * 60 * 1000;
const FRESH_SESSION_SAFETY_MS = 5_000;

export type DisconnectLinkedAccountResult = { success: true; providerId: string } | { success: false; code: "ACCOUNT_NOT_FOUND" | "REAUTHENTICATION_REQUIRED" | "PRIMARY_ACCOUNT_REQUIRED" | "REVOCATION_FAILED" | "SERVICE_UNAVAILABLE"; error: string; reauthProvider?: "twitch" | "google" };

export async function listLinkedAccounts() {
	const requestHeaders = await headers();
	const session = await auth.api.getSession({ headers: requestHeaders });
	if (!session) return { data: null, error: "AUTHENTICATION_REQUIRED" };
	const accounts = await auth.api.listUserAccounts({ headers: requestHeaders });
	return { data: await Promise.all(accounts.map(async (account) => ({ ...account, isPrimary: await isPrimaryTwitchAccount({ ...account, userId: session.user.id }) }))), error: null };
}

async function sessionIdentity() {
	const requestHeaders = await headers();
	const session = await auth.api.getSession({ headers: requestHeaders });
	if (!session?.user.email) throw new Error("AUTHENTICATION_REQUIRED");
	return { requestHeaders, userId: session.user.id, email: session.user.email.toLowerCase() };
}

export async function requestCurrentEmailChangeCode() {
	const { requestHeaders, email } = await sessionIdentity();
	await auth.api.sendVerificationOTP({ headers: requestHeaders, body: { email, type: "email-verification" } });
}

export async function requestNewEmailChangeCode(newEmailInput: string, currentEmailOtp: string) {
	const { requestHeaders } = await sessionIdentity();
	const newEmail = newEmailInput.trim().toLowerCase();
	await auth.api.requestEmailChangeEmailOTP({ headers: requestHeaders, body: { newEmail, otp: currentEmailOtp.trim() } });
}

/** Accepts the code from the current address, so the next Twitch sign-in may change the account email. */
export async function confirmTwitchEmailRefresh(currentEmailOtp: string): Promise<{ success: boolean }> {
	const { requestHeaders, userId, email } = await sessionIdentity();
	try {
		await auth.api.verifyEmailOTP({ headers: requestHeaders, body: { email, otp: String(currentEmailOtp).trim() } });
	} catch (error) {
		if (error instanceof APIError) return { success: false };
		throw error;
	}
	await approveEmailRefresh(await auth.$context, { id: userId, email });
	return { success: true };
}

async function revokeProviderGrant(providerId: string, accessToken: string) {
	if (providerId === "google") {
		const response = await fetch("https://oauth2.googleapis.com/revoke", {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ token: accessToken }),
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok) throw new Error("PROVIDER_REVOCATION_FAILED");
		return;
	}
	if (providerId === "twitch") {
		const clientId = process.env.TWITCH_CLIENT_ID?.trim();
		if (!clientId) throw new Error("PROVIDER_UNAVAILABLE");
		const response = await fetch("https://id.twitch.tv/oauth2/revoke", {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ client_id: clientId, token: accessToken }),
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok) throw new Error("PROVIDER_REVOCATION_FAILED");
	}
}

function isSessionFreshnessError(error: unknown) {
	if (error instanceof Error && /session is not fresh|session_not_fresh/i.test(error.message)) return true;
	if (!error || typeof error !== "object") return false;
	const candidate = error as { code?: unknown; message?: unknown; body?: { code?: unknown; message?: unknown } };
	return [candidate.code, candidate.message, candidate.body?.code, candidate.body?.message].some((value) => typeof value === "string" && /session is not fresh|session_not_fresh/i.test(value));
}

export async function disconnectLinkedAccount(accountId: string): Promise<DisconnectLinkedAccountResult> {
	if (typeof accountId !== "string" || accountId.length < 1 || accountId.length > 255) return { success: false, code: "ACCOUNT_NOT_FOUND", error: "This account is no longer linked." };
	const requestHeaders = await headers();
	const session = await auth.api.getSession({ headers: requestHeaders });
	if (!session) return { success: false, code: "REAUTHENTICATION_REQUIRED", error: "Sign in again before disconnecting this account." };
	const accounts = await auth.api.listUserAccounts({ headers: requestHeaders });
	const account = accounts.find((candidate) => candidate.id === accountId);
	if (!account || (account.providerId !== "twitch" && account.providerId !== "google")) return { success: false, code: "ACCOUNT_NOT_FOUND", error: "This account is no longer linked." };
	if (await isPrimaryTwitchAccount({ ...account, userId: session.user.id })) return { success: false, code: "PRIMARY_ACCOUNT_REQUIRED", error: "Your primary Twitch account is required for Clipify. Manage Runner channels separately." };
	const reauthProvider = ([account.providerId, ...accounts.map((candidate) => candidate.providerId)].find((provider) => provider === "twitch" || provider === "google") ?? undefined) as "twitch" | "google" | undefined;
	if (Date.now() - new Date(session.session.createdAt).getTime() >= FRESH_SESSION_MS - FRESH_SESSION_SAFETY_MS) {
		return { success: false, code: "REAUTHENTICATION_REQUIRED", error: "Sign in again before disconnecting this account.", reauthProvider };
	}
	try {
		const token = await auth.api.getAccessToken({ headers: requestHeaders, body: { accountId: account.id } });
		await revokeProviderGrant(account.providerId, token.accessToken);
		await auth.api.unlinkAccount({ headers: requestHeaders, body: { accountId: account.id } });
		return { success: true, providerId: account.providerId };
	} catch (error) {
		if (isSessionFreshnessError(error)) {
			return { success: false, code: "REAUTHENTICATION_REQUIRED", error: "Sign in again before disconnecting this account.", reauthProvider };
		}
		if (error instanceof Error && (error.message === "PROVIDER_REVOCATION_FAILED" || error.message === "PROVIDER_UNAVAILABLE")) {
			return { success: false, code: "REVOCATION_FAILED", error: "The provider could not disconnect this account. Please try again." };
		}
		return { success: false, code: "SERVICE_UNAVAILABLE", error: "This account could not be disconnected. Please try again." };
	}
}
