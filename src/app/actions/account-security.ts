"use server";

import { applyConfirmedEmail } from "@/server/confirm-contact-email";
import { headers } from "next/headers";
import { APIError } from "better-auth/api";
import { auth } from "@/auth/config";
import { approveEmailRefresh } from "@/auth/providers/twitch-email-refresh";
import { isPrimaryTwitchAccount } from "@/server/primary-twitch-account";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getAccountEmail, hasConfirmedSignInEmail } from "@/auth/confirmed-email";
import { EMAIL_OTP_POLICY, FRESH_SESSION_MS } from "@/auth/credential-policy";
import { isPlaceholderEmail } from "@/auth/placeholder-email";
import { sendAuthOtp } from "@/auth/transactional-mail";
import { tryRateLimit } from "@actions/rateLimit";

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
	// Only Twitch signs this login in; it confirms an address instead of changing one.
	if (!hasConfirmedSignInEmail(session.user)) throw new Error("EMAIL_CONFIRMATION_REQUIRED");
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

const CONFIRMATION_CODE_LENGTH = 6;
const confirmation = (authUserId: string) => `confirm-email:${authUserId}`;
const codeHash = (authUserId: string, code: string) => createHash("sha256").update(`${authUserId}:${code}`).digest("hex");
type PendingConfirmation = { email: string; hash: string; attempts: number };

export type EmailConfirmationResult = { success: true; signIn: boolean } | { success: false; code: "INVALID_EMAIL" | "RATE_LIMITED" | "INVALID_CODE" | "CODE_EXPIRED" | "AUTHENTICATION_REQUIRED"; error: string };

/** A login that only signs in with Twitch confirms where its emails go. Its address is never used to find another login. */
async function unconfirmedLogin() {
	const session = await auth.api.getSession({ headers: await headers() });
	if (!session || hasConfirmedSignInEmail(session.user)) return null;
	return session.user;
}

export async function sendEmailConfirmationCode(input: string): Promise<EmailConfirmationResult> {
	const login = await unconfirmedLogin();
	if (!login) return { success: false, code: "AUTHENTICATION_REQUIRED", error: "Sign in again to confirm your email." };
	const email = String(input).trim().toLowerCase();
	if (!z.email().safeParse(email).success || isPlaceholderEmail(email)) return { success: false, code: "INVALID_EMAIL", error: "Enter a valid email address." };
	const limit = await tryRateLimit({ key: "email-confirmation", points: EMAIL_OTP_POLICY.allowedAttempts, duration: EMAIL_OTP_POLICY.expiresInSeconds, identifier: login.id });
	if (!limit.success) return { success: false, code: "RATE_LIMITED", error: "Please wait a few minutes before you ask for another code." };
	const code = String(randomInt(0, 10 ** CONFIRMATION_CODE_LENGTH)).padStart(CONFIRMATION_CODE_LENGTH, "0");
	const { internalAdapter } = await auth.$context;
	await internalAdapter.deleteVerificationByIdentifier(confirmation(login.id));
	const pending: PendingConfirmation = { email, hash: codeHash(login.id, code), attempts: 0 };
	await internalAdapter.createVerificationValue({ identifier: confirmation(login.id), value: JSON.stringify(pending), expiresAt: new Date(Date.now() + EMAIL_OTP_POLICY.expiresInSeconds * 1000) });
	await sendAuthOtp({ email, otp: code, type: "email-verification" });
	return { success: true, signIn: false };
}

/** Checks the emailed code; applyConfirmedEmail decides where the address goes. */
export async function confirmEmailWithCode(input: string): Promise<EmailConfirmationResult> {
	const login = await unconfirmedLogin();
	if (!login) return { success: false, code: "AUTHENTICATION_REQUIRED", error: "Sign in again to confirm your email." };
	const context = await auth.$context;
	const { internalAdapter } = context;
	const stored = await internalAdapter.findVerificationValue(confirmation(login.id));
	const expired = { success: false as const, code: "CODE_EXPIRED" as const, error: "This code has expired. Send a new one." };
	if (!stored || stored.expiresAt <= new Date()) return expired;
	const pending = JSON.parse(stored.value) as PendingConfirmation;
	const expected = Buffer.from(pending.hash, "hex");
	const given = Buffer.from(codeHash(login.id, String(input).trim()), "hex");
	if (!timingSafeEqual(expected, given)) {
		await internalAdapter.deleteVerificationByIdentifier(confirmation(login.id));
		if (pending.attempts + 1 >= EMAIL_OTP_POLICY.allowedAttempts) return expired;
		await internalAdapter.createVerificationValue({ identifier: confirmation(login.id), value: JSON.stringify({ ...pending, attempts: pending.attempts + 1 }), expiresAt: stored.expiresAt });
		return { success: false, code: "INVALID_CODE", error: "That code is not right. Check the email and try again." };
	}
	// Only one request can use the code.
	if (!(await internalAdapter.consumeVerificationValue(confirmation(login.id)))) return expired;
	const { signIn } = await applyConfirmedEmail(context, login.id, pending.email);
	return { success: true, signIn };
}

/** The address shown in settings, and whether this login can sign in with it. A stand-in address is never shown. */
export async function getAccountEmailStatus() {
	const session = await auth.api.getSession({ headers: await headers() });
	if (!session) return { email: null, confirmed: false, signIn: false };
	return getAccountEmail(session.user.id);
}
