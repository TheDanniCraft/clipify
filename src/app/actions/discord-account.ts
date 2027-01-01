"use server";

import { headers } from "next/headers";
import { auth } from "@/auth/config";
import { availableAutopostProviders } from "@/auth/autopost-providers";
import { isDiscordPersonLinked, unlinkDiscordPerson } from "@/server/autopost/discord-person";
import { resolveBaseUrl } from "@lib/baseUrl";

const RETURN_PATH = "/dashboard/settings?tab=connections";

async function signedInUserId() {
	return (await auth.api.getSession({ headers: await headers() }))?.user.id ?? null;
}

export async function readDiscordAccount() {
	const userId = await signedInUserId();
	if (!userId) return { available: false, linked: false };
	const available = availableAutopostProviders().discord;
	return { available, linked: available && (await isDiscordPersonLinked(userId)) };
}

/** Discord itself confirms who the person is, so nobody can link a stranger's Clipify account with a link they sent. */
export async function connectDiscordAccount(): Promise<{ success: true; url: string } | { success: false; error: string }> {
	if (!(await signedInUserId())) return { success: false, error: "Sign in again to link Discord." };
	if (!availableAutopostProviders().discord) return { success: false, error: "Discord is not available right now." };
	try {
		const result = await auth.api.linkSocialAccount({
			headers: await headers(),
			body: { provider: "discord", callbackURL: `${RETURN_PATH}&discord=linked`, errorCallbackURL: new URL(`${RETURN_PATH}&discord=failed`, resolveBaseUrl()).href, disableRedirect: true, additionalData: { discordPerson: true } },
		});
		if (!result.url) return { success: false, error: "Discord could not be opened. Please try again." };
		// The provider is set up to add the bot to a server. Here it only asks who the person is.
		const url = new URL(result.url);
		url.searchParams.set("scope", "identify");
		url.searchParams.delete("permissions");
		return { success: true, url: url.href };
	} catch {
		return { success: false, error: "Discord could not be opened. Please try again." };
	}
}

export async function disconnectDiscordAccount(): Promise<{ success: boolean; error?: string }> {
	const userId = await signedInUserId();
	if (!userId) return { success: false, error: "Sign in again to disconnect Discord." };
	await unlinkDiscordPerson(userId);
	return { success: true };
}
