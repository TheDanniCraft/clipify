import type { TwitchClip } from "@/app/lib/types";

export type SaturatedWindow = { start: string; end: string };
export type HistoryCrawlState = {
	firstFetchAt?: string;
	backfillWindowEnd?: string;
	backfillWindowSizeMs?: number;
	backfillCursor?: string;
	backfillWindowPages?: number;
	backfillComplete?: boolean;
	backfillSaturated?: SaturatedWindow[];
	/** Last refresh request applied to history, so a retried job does not start over. */
	backfillRequestMarker?: string;
	lastBackfillSyncAt?: string;
};
type Page = { clips: TwitchClip[]; cursor?: string };
export type HistoryRequest = { start?: string; end?: string; cursor?: string; featured?: boolean };

const DAY = 24 * 60 * 60 * 1000;
/** The recent crawl owns the newest week; history starts below it. */
const RECENT_WINDOW_MS = 7 * DAY;
export const DEFAULT_HISTORY_MAX_WINDOW_MS = 365 * DAY;
/** Twitch truncates clip times to the minute, so narrower windows cannot separate clips. */
export const HISTORY_MIN_WINDOW_MS = 60_000;
/** Split before Twitch's ~1,000-result cap so a window never silently truncates. */
const SPLIT_PAGES = 9;
/** Size the next window so it is expected to hold about this many clips. */
const TARGET_CLIPS_PER_WINDOW = 500;
const MAX_SATURATED_WINDOWS = 100;

/** A refresh rescans finished history from the newest clips; unfinished history keeps its position. Stored clips stay available. */
export function restartFinishedHistory(state: HistoryCrawlState, requestMarker?: string) {
	if (requestMarker && requestMarker === state.backfillRequestMarker) return;
	state.backfillRequestMarker = requestMarker;
	if (!state.backfillComplete) return;
	state.backfillComplete = false;
	state.backfillWindowEnd = undefined;
	state.backfillWindowSizeMs = undefined;
	state.backfillCursor = undefined;
	state.backfillWindowPages = undefined;
	state.backfillSaturated = undefined;
}

/**
 * Walks history newest to oldest in wide windows and splits only where Twitch's cap is near.
 * State changes only after a page is stored, so a failed request or write resumes exactly.
 */
export async function crawlHistory(state: HistoryCrawlState, options: { now: number; lowerBound: number; budget: number; maxWindowMs?: number; fetch: (request: HistoryRequest) => Promise<Page>; store: (clips: TwitchClip[]) => Promise<void>; shouldStop?: () => boolean }) {
	const maxWindowMs = Math.max(HISTORY_MIN_WINDOW_MS, options.maxWindowMs ?? DEFAULT_HISTORY_MAX_WINDOW_MS);
	let used = 0;

	if (!state.firstFetchAt) {
		// Preview seed: all-time top clips, then featured clips. Twitch listings are lossy, so this never completes history.
		for (const featured of [undefined, true] as const) {
			if (used >= options.budget || options.shouldStop?.()) return { requestsUsed: used, complete: false };
			const page = await options.fetch({ start: undefined, end: undefined, cursor: undefined, featured });
			used += 1;
			await options.store(page.clips);
		}
		state.firstFetchAt = new Date(options.now).toISOString();
	}

	// Cursors are query-specific; one without its window cannot be resumed.
	if (state.backfillCursor && (!state.backfillWindowEnd || state.backfillWindowPages === undefined)) state.backfillCursor = undefined;

	while (used < options.budget && !state.backfillComplete && !options.shouldStop?.()) {
		const end = state.backfillWindowEnd ? Date.parse(state.backfillWindowEnd) : options.now - RECENT_WINDOW_MS;
		if (!Number.isFinite(end) || end <= options.lowerBound) {
			state.backfillComplete = true;
			break;
		}
		const stored = Number(state.backfillWindowSizeMs);
		const size = Math.min(maxWindowMs, Math.max(HISTORY_MIN_WINDOW_MS, Number.isFinite(stored) && stored > 0 ? stored : maxWindowMs));
		const start = Math.max(options.lowerBound, end - size);
		const page = await options.fetch({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), cursor: state.backfillCursor });
		used += 1;
		await options.store(page.clips);
		const pages = (state.backfillWindowPages ?? 0) + 1;

		if (page.cursor && pages >= SPLIT_PAGES && size > HISTORY_MIN_WINDOW_MS) {
			// Retry the same end with half the range; the next query starts without a cursor.
			state.backfillWindowEnd = new Date(end).toISOString();
			state.backfillWindowSizeMs = Math.max(HISTORY_MIN_WINDOW_MS, Math.floor(size / 2));
			state.backfillCursor = undefined;
			state.backfillWindowPages = 0;
			continue;
		}
		if (page.cursor) {
			state.backfillWindowEnd = new Date(end).toISOString();
			state.backfillWindowSizeMs = size;
			state.backfillCursor = page.cursor;
			state.backfillWindowPages = pages;
			continue;
		}

		if (pages >= SPLIT_PAGES && size <= HISTORY_MIN_WINDOW_MS) {
			// Even one minute holds more than Twitch returns; keep what we got and let verification retry it.
			state.backfillSaturated = [...(state.backfillSaturated ?? []), { start: new Date(start).toISOString(), end: new Date(end).toISOString() }].slice(-MAX_SATURATED_WINDOWS);
		}
		const clipsInWindow = (pages - 1) * 100 + page.clips.length;
		const scaled = size * (TARGET_CLIPS_PER_WINDOW / Math.max(1, clipsInWindow));
		state.backfillWindowSizeMs = Math.round(Math.min(maxWindowMs, Math.max(HISTORY_MIN_WINDOW_MS, Math.min(size * 4, Math.max(size / 4, scaled)))));
		state.backfillWindowEnd = new Date(start).toISOString();
		state.backfillCursor = undefined;
		state.backfillWindowPages = 0;
		if (start <= options.lowerBound) state.backfillComplete = true;
	}
	state.lastBackfillSyncAt = new Date(options.now).toISOString();
	return { requestsUsed: used, complete: Boolean(state.backfillComplete) };
}
