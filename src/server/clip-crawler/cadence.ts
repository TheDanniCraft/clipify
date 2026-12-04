export type LiveStatus = { state: "live" | "offline" | "unknown"; endedAt?: number };
export type CadenceInput = {
	kind: "recent" | "backfill";
	now: number;
	backfillComplete: boolean;
	recentPending: boolean;
	seeding: boolean;
	live: LiveStatus;
	/** Latest overlay activity (creation, playback, editor or OBS source), if any. */
	lastActiveAt?: number;
	signedUpAt?: number;
	/** Consecutive completed recent scans that found no new clips. */
	idleStreak: number;
	random?: () => number;
};

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const LIVE_SCAN_MS = 90 * SECOND;
export const ACTIVE_SCAN_MS = 10 * MINUTE;
export const RECENT_USE_SCAN_MS = 15 * MINUTE;
export const DORMANT_BASE_MS = 30 * MINUTE;
export const DORMANT_MAX_MS = DAY;
/** Without a current live snapshot nobody may fall into long dormant backoff. */
export const UNKNOWN_LIVE_MAX_MS = 15 * MINUTE;
/** Twitch indexes some clips late; rescan the stream period after it ends. */
export const POST_STREAM_RESCANS_MS = [10 * MINUTE, 30 * MINUTE] as const;
const JITTER = 0.15;

function jitter(delay: number, random: () => number) {
	return Math.round(delay * (1 - JITTER + 2 * JITTER * random()));
}

/** Recent-scan interval by tier: live, just ended, active, used this month, dormant with backoff. */
export function recentScanDelay(input: Omit<CadenceInput, "kind" | "backfillComplete" | "seeding">) {
	const random = input.random ?? Math.random;
	if (input.recentPending) return MINUTE;
	if (input.live.state === "live") return jitter(LIVE_SCAN_MS, random);
	const sinceActive = input.lastActiveAt === undefined ? Infinity : input.now - input.lastActiveAt;
	const sinceSignup = input.signedUpAt === undefined ? Infinity : input.now - input.signedUpAt;
	let delay: number;
	if (sinceActive < DAY || sinceSignup < DAY) delay = ACTIVE_SCAN_MS;
	else if (sinceActive < 30 * DAY) delay = RECENT_USE_SCAN_MS;
	else delay = Math.min(DORMANT_MAX_MS, DORMANT_BASE_MS * 2 ** Math.min(16, Math.max(0, input.idleStreak)));
	if (input.live.state === "unknown") delay = Math.min(delay, UNKNOWN_LIVE_MAX_MS);
	delay = jitter(delay, random);
	if (input.live.state === "offline" && input.live.endedAt !== undefined) {
		const rescan = POST_STREAM_RESCANS_MS.map((offset) => input.live.endedAt! + offset).find((at) => at > input.now);
		if (rescan !== undefined) delay = Math.min(delay, rescan - input.now);
	}
	return delay;
}

/** When the job should run next; null retires a completed history job. */
export function nextCrawlAt(input: CadenceInput): Date | null {
	if (input.kind === "backfill") {
		if (input.backfillComplete) return null;
		if (input.seeding) return new Date(input.now);
		const active = input.lastActiveAt !== undefined && input.now - input.lastActiveAt < DAY;
		return new Date(input.now + (active ? MINUTE : 5 * MINUTE));
	}
	return new Date(input.now + recentScanDelay(input));
}
