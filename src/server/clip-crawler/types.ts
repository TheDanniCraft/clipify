export type ClipCrawlOptions = {
	kind: "recent" | "backfill";
	/** A creator asked for a refresh: restart the recent scan and rescan finished history. */
	force?: boolean;
	requestMarker?: string;
	requestBudget: number;
};
export type ClipCrawlResult = {
	status: "completed" | "busy" | "unavailable" | "retry";
	backfillComplete?: boolean;
	recentPending?: boolean;
	retryAt?: string;
	/** Consecutive completed recent scans without a newer clip. */
	idleStreak?: number;
};
