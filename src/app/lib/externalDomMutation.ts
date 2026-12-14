// Page translation and some extensions replace text nodes React still tracks. React's next
// update then fails inside insertBefore/removeChild with a NotFoundError that no app code caused.
const AUTO_RECOVERY_WINDOW_MS = 30_000;
let lastAutoRecoveryAt = Number.NEGATIVE_INFINITY;

export function isExternalDomMutationError(error: unknown) {
	if (!error || typeof error !== "object") return false;
	const { name, message } = error as { name?: unknown; message?: unknown };
	return name === "NotFoundError" && typeof message === "string" && /insertBefore|removeChild|object can ?not be found here/i.test(message);
}

/** A fresh render discards the rewritten nodes. Retry once, then let the visitor decide, so a repeating crash cannot loop. */
export function canAutoRecover(now = Date.now()) {
	return now - lastAutoRecoveryAt > AUTO_RECOVERY_WINDOW_MS;
}

export function markAutoRecovery(now = Date.now()) {
	lastAutoRecoveryAt = now;
}
