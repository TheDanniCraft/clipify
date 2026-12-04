/** A queued crawl slice stops after this long and continues in the next job. */
const CLIP_SLICE_DEADLINE_MS = 30_000;
/** Leave this share of the Twitch rate-limit bucket for interactive requests. */
const CLIP_RATE_LIMIT_RESERVE = 0.1;

function headerNumber(headers: Record<string, unknown> | undefined, name: string) {
	const raw = headers?.[name];
	const parsed = Number.parseInt(String(Array.isArray(raw) ? raw[0] : (raw ?? "")), 10);
	return Number.isFinite(parsed) ? parsed : undefined;
}

/** Bounds one crawl slice by time and by the remaining Twitch rate-limit bucket. */
export function createClipSliceGuard(startedAt = Date.now(), deadlineMs = CLIP_SLICE_DEADLINE_MS) {
	let pauseUntil: string | undefined;
	return {
		observe(headers: Record<string, unknown> | undefined) {
			const limit = headerNumber(headers, "ratelimit-limit");
			const remaining = headerNumber(headers, "ratelimit-remaining");
			const reset = headerNumber(headers, "ratelimit-reset");
			if (limit && remaining !== undefined && remaining < limit * CLIP_RATE_LIMIT_RESERVE) pauseUntil = new Date(reset ? reset * 1000 : Date.now() + 60_000).toISOString();
		},
		shouldStop: () => Boolean(pauseUntil) || Date.now() - startedAt >= deadlineMs,
		pauseUntil: () => pauseUntil,
	};
}
