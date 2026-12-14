const prefix = "clipify:oauth-login-retry:";
const lifetime = 10 * 60 * 1000;
const loginPaths = ["/login", "/login/editor"];

function isAuthorizationLogin(path: string): boolean {
	const url = new URL(path, "https://clipify.invalid");
	return url.origin === "https://clipify.invalid" && loginPaths.includes(url.pathname) && !url.hash && url.searchParams.has("client_id") && url.searchParams.has("sig");
}

/** Keep retry navigation out of the proxy's doubly encrypted OAuth state. */
export function saveOAuthLoginRetry(storage: Storage, path: string): string {
	if (!isAuthorizationLogin(path)) throw new Error("INVALID_LOGIN_CONTINUATION");
	const id = crypto.randomUUID();
	storage.setItem(prefix + id, JSON.stringify({ path, expiresAt: Date.now() + lifetime }));
	return `${new URL(path, "https://clipify.invalid").pathname}?oauthRetry=${id}`;
}

/** Put a signed request back into the address bar, where the provider client reads it. False means it expired. */
export function resumeOAuthLogin(): boolean {
	if (!new URLSearchParams(window.location.search).has("oauthRetry")) return true;
	const path = restoreOAuthLoginRetry(window.sessionStorage, window.location.search);
	if (!path) return false;
	window.history.replaceState(window.history.state, "", path);
	return true;
}

/** Carry the signed request to the other sign-in page unchanged; only the last Twitch failure stays behind. */
export function oauthLoginPath(page: "/login" | "/login/editor"): string {
	const query = new URLSearchParams(window.location.search);
	for (const key of ["error", "error_description", "errorCode"]) query.delete(key);
	return `${page}?${query}`;
}

export function restoreOAuthLoginRetry(storage: Storage, search: string): string | null {
	const parameters = new URLSearchParams(search);
	const id = parameters.get("oauthRetry");
	if (!id || !/^[\da-f-]{36}$/.test(id)) return null;
	const key = prefix + id;
	const raw = storage.getItem(key);
	storage.removeItem(key);
	if (!raw) return null;
	try {
		const saved = JSON.parse(raw);
		if (typeof saved.path !== "string" || typeof saved.expiresAt !== "number" || saved.expiresAt <= Date.now() || !isAuthorizationLogin(saved.path)) return null;
		const url = new URL(saved.path, "https://clipify.invalid");
		// The provider failure is presentation only; retain every signed parameter.
		for (const key of ["error", "errorCode"]) if (parameters.has(key)) url.searchParams.set(key, parameters.get(key)!);
		return url.pathname + url.search;
	} catch {
		return null;
	}
}
