export function isPreviewEnv(env: NodeJS.ProcessEnv = process.env) {
	return String(env.IS_PREVIEW).toLowerCase() === "true";
}

export function isCoolifyEnv(env: NodeJS.ProcessEnv = process.env) {
	return Object.keys(env).some((key) => /^COOLIFY_/.test(key));
}

function isCoolifyRuntimeEnv(env: NodeJS.ProcessEnv) {
	return Boolean(env.COOLIFY_RESOURCE_UUID || env.COOLIFY_CONTAINER_NAME);
}

export function resolveBaseUrl(env: NodeJS.ProcessEnv = process.env): URL {
	let url: string;
	const coolifyUrl = env.COOLIFY_URL;
	const usesCoolifyUrl = Boolean(coolifyUrl && (isCoolifyRuntimeEnv(env) || !env.NEXT_PUBLIC_BASE_URL));

	if (usesCoolifyUrl) {
		const rawCoolifyUrl = coolifyUrl!;
		const parts = rawCoolifyUrl
			.split(",")
			.map((part) => part.trim())
			.filter(Boolean);
		url = parts[0] || rawCoolifyUrl.trim();
	} else if (env.NEXT_PUBLIC_BASE_URL) {
		url = env.NEXT_PUBLIC_BASE_URL;
	} else if (env.NODE_ENV === "development") {
		url = "http://localhost:3000";
	} else {
		url = "https://clipify.us/";
	}

	if (!/^https?:\/\//.test(url)) {
		url = `http://${url}`;
	}

	if (usesCoolifyUrl) {
		const hostname = new URL(url).hostname;
		url = `https://${hostname}`;
	}

	return new URL(url);
}

/** The address Twitch sends EventSub messages to. Production uses TWITCH_EVENTSUB_URL. A preview uses TWITCH_EVENTSUB_PREVIEW_URL when set, the shared Payload Bay route that every preview's Crane receives from, and otherwise its own address. */
export function resolveEventSubCallbackUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
	if (isPreviewEnv(env)) return env.TWITCH_EVENTSUB_PREVIEW_URL?.trim() || new URL("/eventsub", resolveBaseUrl(env)).toString();
	return env.TWITCH_EVENTSUB_URL;
}

/** Earlier EventSub addresses of this deployment, from the comma separated TWITCH_EVENTSUB_PREVIOUS_URLS. Only subscriptions at these addresses may be moved to the current one, because production, previews and local development share one Twitch app. */
export function resolveEventSubPreviousCallbackUrls(env: NodeJS.ProcessEnv = process.env): string[] {
	return (env.TWITCH_EVENTSUB_PREVIOUS_URLS ?? "")
		.split(",")
		.map((url) => url.trim())
		.filter(Boolean);
}
