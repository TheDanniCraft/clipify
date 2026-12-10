export type RecapClip = {
	id: string;
	title: string;
	url: string;
	clipperId: string;
	clipperName: string;
	createdAt: string;
	views: number;
	duration: number;
	gameId: string | null;
	vodOffset: number | null;
	videoId: string | null;
	thumbnailUrl: string | null;
};

export type RecapClipRef = Pick<RecapClip, "id" | "title" | "url" | "clipperName" | "createdAt" | "views" | "duration" | "thumbnailUrl">;

export type RoleKey = "never-alone" | "main-character" | "trigger-happy" | "sharpshooter" | "rookie" | "storyteller" | "short-and-sweet" | "night-owl" | "early-bird" | "all-rounder" | "welcome-back" | "first-on-the-scene" | "always-there";

/** The option picked for each award. Empty when someone went straight to the results. */
export type Answers = Partial<Record<RoleKey, string>>;

/** Structured facts only. Copy and number formatting live in the UI. */
export type CommunityRole = {
	key: RoleKey;
	names: string[];
	value: number;
	total?: number;
	/** Who to choose from in the vote, with the winner among them. For a pair every option is a pair. */
	options: string[][];
	/** The top six, winner first. */
	ranking: { names: string[]; value: number; total?: number }[];
};

export type ClockBin = { minute: number; count: number };

/** A category with its Twitch box art. */
export type RecapCategory = { name: string; artworkUrl: string | null; clips: number; averageViews: number };
export type RecapGames = Record<string, { name: string; artworkUrl: string | null }>;

export type RecapCard =
	| { id: "opener"; clip: RecapClipRef }
	| { id: "year"; clips: number; clippers: number; streamDays: number; firstTimers: number; days: Record<string, number>; titles: Record<string, string> }
	| { id: "first-year"; clips: number; firstClip: RecapClipRef }
	| { id: "growth"; clips: [number, number]; clippers: [number, number] }
	/** Clips per half hour of stream time. Half of them or more fall into the bins `from` up to, but not including, `to`. */
	| { id: "warm-up"; from: number; to: number; earlyClips: number; total: number; bins: number[] }
	/** Every night with clips, and the nights that stood out. `lines` holds the views of each clip; on very busy channels one line stands for `unit` clips and has the views of the best one. `line` is the most watched one of a peak night. */
	| { id: "highlights"; unit: number; nights: { day: string; clips: number; lines: number[] }[]; peaks: { day: string; clips: number; views: number; title: string; line: number }[]; feed: (Pick<RecapClip, "id" | "title" | "clipperName"> & { day: string })[] }
	| { id: "quiet-half-hour"; minute: number; count: number; before: number; after: number; weekdays: number[]; daysWithClip: number; streamDays: number; bins: ClockBin[] }
	| { id: "rush-hour"; minute: number; count: number; bins: ClockBin[] }
	/** All seven weekdays, Monday first. `perDay` is 0 for a weekday without clips. */
	| { id: "best-night"; most: number; best: number; nights: { weekday: number; days: number; perDay: number }[] }
	| { id: "category-gap"; usual: RecapCategory; gap: RecapCategory; averageViews: number }
	| { id: "moment"; clip: RecapClipRef; takes: { clipperName: string; title: string; after: number }[]; clippers: number }
	/** `nth` is the place of a clip among all that count, for lists that only show some of them. */
	| { id: "noob-counter"; count: number; words: string[]; titles: (Pick<RecapClip, "id" | "title" | "clipperName"> & { word: string; nth: number })[] }
	| { id: "concentration"; share: number; views: number; clips: number; top: RecapClipRef[]; topViews: number[] }
	/** The fewest people who together made half of the community's clips. `names` and `others` can be shorter than the counts. */
	| { id: "core-crew"; people: number; clippers: number; clips: number; total: number; names: string[]; others: string[] }
	| { id: "roles"; roles: CommunityRole[] }
	| { id: "thanks"; names: string[]; clips: number };

/** Supporting numbers for the share picture. */
export type RecapStats = { views: number; seconds: number; weekStreak: number; peakMinute: number; months: { month: string; clips: number }[]; categories: RecapCategory[]; topClips: RecapClipRef[] };

export type ClippedRecap = {
	year: number;
	/** First and last day of the recap, as calendar days. */
	from: string;
	to: string;
	stats: RecapStats | null;
	/** Twitch avatars by clipper name. Someone without one gets their initials. */
	avatars: Record<string, string>;
	timeZone: string;
	creator: { id: string; name: string; avatarUrl: string | null };
	cards: RecapCard[];
};

export type CardOf<Id extends RecapCard["id"]> = Extract<RecapCard, { id: Id }>;

/** An award with fewer people to choose from has no vote. */
export const MIN_NOMINEES = 3;
