import "server-only";
import { readBoundedResponse } from "@lib/clipExport";
import { AutopostError } from "./render";

const MAX_JSON = 256 * 1024;

/** Provider calls never follow redirects and never persist raw provider responses. */
export async function providerFetch(url: string | URL, init: RequestInit & { signal: AbortSignal; timeoutMs?: number }) {
	const signal = AbortSignal.any([init.signal, AbortSignal.timeout(init.timeoutMs ?? 30000)]);
	try {
		return await fetch(url, { ...init, signal, redirect: init.redirect ?? "error" });
	} catch {
		init.signal.throwIfAborted();
		throw new AutopostError("provider_unavailable");
	}
}

/** Post IDs can be larger than JavaScript's safe integers; those keep their exact digits as text. */
export function keepLargeIds(_key: string, value: unknown, context?: { source?: string }) {
	return typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value) && context?.source ? context.source : value;
}

export async function readProviderJson(response: Response, signal: AbortSignal): Promise<unknown> {
	try {
		const text = new TextDecoder().decode(await readBoundedResponse(response, MAX_JSON, signal));
		return text ? JSON.parse(text, keepLargeIds) : null;
	} catch {
		signal.throwIfAborted();
		throw new AutopostError("provider_unavailable");
	}
}

/** Maps HTTP status to a stored error code; 401 means the creator must reconnect the account. */
export function providerStatusError(provider: string, status: number) {
	if (status === 401) return new AutopostError(`${provider}_reconnect_required`, false);
	if (status === 403) return new AutopostError(`${provider}_permission_denied`, false);
	if (status === 429) return new AutopostError(`${provider}_rate_limited`);
	if (status >= 500) return new AutopostError(`${provider}_unavailable`);
	return new AutopostError(`${provider}_rejected`, false);
}
