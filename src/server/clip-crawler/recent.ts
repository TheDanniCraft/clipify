import type { TwitchClip } from "@/app/lib/types";

export type RecentCrawlState = {
	/** Oldest clip time the scan in progress must reach. */
	recentScanStart?: string;
	recentScanEnd?: string;
	recentRequestMarker?: string;
	recentWindowEnd?: string;
	recentWindowSizeMs?: number;
	recentCursor?: string;
	recentWindowPages?: number;
	lastIncrementalSyncAt?: string;
	/** Newest clip creation time any completed scan has seen. */
	newestClipAt?: string;
	/** Newest clip creation time seen by the scan in progress. */
	recentScanNewest?: string;
	/** Consecutive completed scans without a clip newer than newestClipAt. */
	recentIdleStreak?: number;
};
type Page = { clips: TwitchClip[]; cursor?: string };
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
/** At least one week; after a pause, back to just before the last completed scan so no clips are skipped. */
function scanStart(state: RecentCrawlState, scanEnd: number) {
	const last = Date.parse(state.lastIncrementalSyncAt ?? "");
	return Math.min(scanEnd - WEEK, Number.isFinite(last) ? last - DAY : Infinity);
}
function finishScan(state: RecentCrawlState) {
	const seen = state.recentScanNewest ? Date.parse(state.recentScanNewest) : NaN;
	const known = state.newestClipAt ? Date.parse(state.newestClipAt) : NaN;
	if (Number.isFinite(seen) && (!Number.isFinite(known) || seen > known)) {
		state.newestClipAt = state.recentScanNewest;
		state.recentIdleStreak = 0;
	} else state.recentIdleStreak = (state.recentIdleStreak ?? 0) + 1;
	state.recentScanNewest = undefined;
	state.lastIncrementalSyncAt = state.recentScanEnd;
	state.recentScanStart = undefined;
	state.recentScanEnd = undefined;
	state.recentWindowEnd = undefined;
	state.recentCursor = undefined;
	state.recentWindowPages = 0;
}
/** A stable date range and cursor survive bounded jobs; dense windows shrink instead of skipping clips. */
export async function crawlRecentClips(state: RecentCrawlState, options: { now: number; budget: number; force: boolean; fetch: (start: string, end: string, cursor?: string) => Promise<Page>; store: (clips: TwitchClip[]) => Promise<void>; shouldStop?: () => boolean }) {
	if (options.force || !state.recentScanEnd) {
		state.recentScanEnd = new Date(options.now).toISOString();
		state.recentScanStart = new Date(scanStart(state, options.now)).toISOString();
		state.recentWindowEnd = state.recentScanEnd;
		state.recentCursor = undefined;
		state.recentWindowPages = 0;
		state.recentWindowSizeMs = WEEK;
		state.recentScanNewest = undefined;
	}
	const scanEnd = Date.parse(state.recentScanEnd);
	const lowerBound = state.recentScanStart ? Date.parse(state.recentScanStart) : scanStart(state, scanEnd);
	let used = 0;
	while (used < options.budget && !options.shouldStop?.()) {
		const end = Date.parse(state.recentWindowEnd ?? state.recentScanEnd);
		if (end <= lowerBound) {
			finishScan(state);
			return { pending: false, requestsUsed: used };
		}
		const size = Math.min(WEEK, Math.max(1000, state.recentWindowSizeMs ?? WEEK));
		const start = Math.max(lowerBound, end - size);
		const page = await options.fetch(new Date(start).toISOString(), new Date(end).toISOString(), state.recentCursor);
		used += 1;
		await options.store(page.clips);
		for (const clip of page.clips) {
			const created = Date.parse(clip.created_at);
			if (Number.isFinite(created) && !(Date.parse(state.recentScanNewest ?? "") >= created)) state.recentScanNewest = new Date(created).toISOString();
		}
		const pages = (state.recentWindowPages ?? 0) + 1;
		if (pages >= 10 && page.clips.length === 100) {
			if (size <= 1000) throw new Error("Clip density exceeds the smallest crawl window");
			state.recentWindowSizeMs = Math.max(1000, Math.floor(size / 2));
			state.recentCursor = undefined;
			state.recentWindowPages = 0;
			continue;
		}
		if (page.cursor) {
			state.recentCursor = page.cursor;
			state.recentWindowPages = pages;
		} else {
			state.recentWindowEnd = new Date(start).toISOString();
			state.recentCursor = undefined;
			state.recentWindowPages = 0;
			if (page.clips.length < 100) state.recentWindowSizeMs = Math.min(WEEK, size * 2);
		}
	}
	// Completion after the final page does not require another provider request.
	if (Date.parse(state.recentWindowEnd ?? state.recentScanEnd) <= lowerBound) {
		finishScan(state);
		return { pending: false, requestsUsed: used };
	}
	return { pending: true, requestsUsed: used };
}
