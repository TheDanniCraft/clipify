"use client";
import { useMemo } from "react";
import { useLocale } from "react-aria-components/I18nProvider";
import { formatDisplayDate } from "@lib/dateFormat";
import type { CommunityRole, RecapCard, RoleKey } from "@lib/clipped/types";

/** Browser-locale numbers and clock times for values that are already in the creator's timezone. */
export function useRecapFormat() {
	const { locale } = useLocale();
	return useMemo(() => {
		const number = new Intl.NumberFormat(locale);
		const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
		const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
		const clock = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
		// Weekdays and lists sit inside English sentences.
		const longDay = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" });
		const shortMonth = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
		const longMonth = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" });
		const list = new Intl.ListFormat("en", { type: "conjunction" });
		const either = new Intl.ListFormat("en", { type: "disjunction" });
		return {
			either: (items: string[]) => either.format(items),
			number: (value: number) => number.format(value),
			decimal: (value: number) => decimal.format(value),
			date: (day: string) => formatDisplayDate(day, locale, { timeZone: "UTC" }),
			percent: (value: number) => percent.format(value),
			clock: (minute: number) => clock.format(Date.UTC(2026, 0, 1, 0, minute % 1440)),
			longMonth: (day: string) => longMonth.format(Date.parse(day)),
			month: (day: string) => shortMonth.format(Date.parse(day)),
			// 4 January 2026 is a Sunday.
			weekday: (weekday: number) => longDay.format(Date.UTC(2026, 0, 4 + weekday)),
			list: (items: string[]) => list.format(items),
			offset: (seconds: number) => {
				const minutes = Math.round(seconds / 60);
				return [Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h` : "", minutes % 60 ? `${minutes % 60} min` : ""].filter(Boolean).join(" ");
			},
		};
	}, [locale]);
}
export type RecapFormat = ReturnType<typeof useRecapFormat>;

type AwardSlide = `award-${RoleKey}`;
export type SlideId = RecapCard["id"] | "winners" | "share" | AwardSlide;
const titles: Record<Exclude<SlideId, AwardSlide>, string> = {
	opener: "Clip of the Year",
	year: "Your Year",
	"first-year": "Your First Year",
	growth: "You Grew",
	"warm-up": "Warm-Up",
	highlights: "Your Highlights",
	"quiet-half-hour": "The Quiet Half Hour",
	"rush-hour": "Rush Hour",
	"best-night": "Your Best Night",
	"category-gap": "Category Gap",
	moment: "The Moment Everyone Clipped",
	"noob-counter": "Noob Counter",
	concentration: "Where the Views Went",
	"core-crew": "Your Core Crew",
	roles: "Your Votes",
	winners: "Your Winners",
	thanks: "Credits",
	share: "Share",
};

export const roleTitles: Record<RoleKey, string> = {
	"never-alone": "It's a Match",
	"main-character": "Main Character",
	"trigger-happy": "Trigger Happy",
	sharpshooter: "Sharpshooter",
	rookie: "Rookie of the Year",
	storyteller: "Storyteller",
	"short-and-sweet": "Short and Sweet",
	"night-owl": "Night Owl",
	"early-bird": "Early Bird",
	"all-rounder": "All-Rounder",
	"welcome-back": "Welcome Back",
	"first-on-the-scene": "First on the Scene",
	"always-there": "Always There",
};

export const awardSlide = (key: RoleKey): AwardSlide => `award-${key}`;
/** The award a slide is about, if it is about a single one. */
export const awardOf = (slide: SlideId) => (slide.startsWith("award-") ? (slide.slice("award-".length) as RoleKey) : null);
export function slideTitle(slide: SlideId) {
	const award = awardOf(slide);
	return award ? roleTitles[award] : titles[slide as Exclude<SlideId, AwardSlide>];
}

export const chapters: { title: string; slides: SlideId[] }[] = [
	{ title: "Your year", slides: ["opener", "year", "first-year", "growth"] },
	{ title: "Your streams", slides: ["highlights", "warm-up", "quiet-half-hour", "rush-hour", "best-night", "category-gap"] },
	{ title: "Your clips", slides: ["moment", "noob-counter", "concentration"] },
	{ title: "Your people", slides: ["core-crew", "roles", "thanks"] },
	{ title: "Share", slides: ["share"] },
];

/** What someone has to do to win it. */
export const roleClaims: Record<RoleKey, string> = {
	"never-alone": "Clip you on the same days the most often",
	"main-character": "Named in the most clip titles by others",
	"trigger-happy": "Makes the most clips",
	sharpshooter: "Usually gets the most views per clip",
	rookie: "Most clips from someone new this year",
	storyteller: "Makes the longest clips",
	"short-and-sweet": "Makes the shortest clips",
	"night-owl": "Usually clips the latest",
	"early-bird": "Usually clips the earliest",
	"all-rounder": "Clips the most different categories",
	"welcome-back": "Came back after the longest break",
	"first-on-the-scene": "First to clip the most shared moments",
	"always-there": "Clips you on the most days",
};

/** One option of the vote as a single value. Twitch names can't contain a plus. */
export const voteFor = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b)).join("+");

/** The number behind a place in the ranking. */
export function roleScore(key: RoleKey, { value }: { value: number }, format: RecapFormat) {
	const count = (one: string, many: string) => `${format.number(Math.round(value))} ${Math.round(value) === 1 ? one : many}`;
	switch (key) {
		case "never-alone":
			// A digit more, because the first places are often this close.
			return `${format.decimal(value)}% of days`;
		case "main-character":
			return count("title", "titles");
		case "trigger-happy":
		case "rookie":
			return count("clip", "clips");
		case "sharpshooter":
			return `${format.number(value)} ${value === 1 ? "view" : "views"}`;
		case "storyteller":
		case "short-and-sweet":
			return `${format.decimal(value)} seconds`;
		case "night-owl":
		case "early-bird":
			return format.clock(value);
		case "all-rounder":
			return count("category", "categories");
		case "first-on-the-scene":
			return count("moment", "moments");
		case "welcome-back":
		case "always-there":
			return count("day", "days");
	}
}

export function roleFact(role: CommunityRole, format: RecapFormat) {
	const clips = (count: number) => `${format.number(count)} ${count === 1 ? "clip" : "clips"}`;
	const views = (count: number) => `${format.number(Math.round(count))} ${Math.round(count) === 1 ? "view" : "views"}`;
	switch (role.key) {
		case "never-alone":
			return `Both clipped you on the same ${format.number(role.total ?? 0)} days`;
		case "main-character":
			return `In ${format.number(role.value)} different clip titles by other people`;
		case "trigger-happy":
			return `${clips(role.value)}, usually with ${views(role.total ?? 0)}`;
		case "sharpshooter":
			return `${clips(role.total ?? 0)}, usually with ${views(role.value)}`;
		case "rookie":
			return `New this year, and already at ${clips(role.value)}`;
		case "storyteller":
			return `Takes ${format.number(Math.round(role.value))} seconds to tell it properly`;
		case "short-and-sweet":
			return `Needs only ${format.number(Math.round(role.value))} seconds per clip`;
		case "night-owl":
		case "early-bird":
			return `Usually clips around ${format.clock(role.value)}`;
		case "all-rounder":
			return `Clipped you in ${format.number(role.value)} different categories`;
		case "welcome-back":
			return `Clipped you again after ${role.value >= 730 ? `${format.number(Math.floor(role.value / 365))} years` : "more than a year"} away`;
		case "first-on-the-scene":
			return `First to clip ${format.number(role.value)} moments that others clipped too`;
		case "always-there":
			return `Clipped you on ${format.number(role.value)} different days`;
	}
}

/** Twitch serves every profile picture in fixed sizes. */
export const pictureUrl = (url: string | undefined, size: 70 | 150) => url?.replace(/-(?:70x70|150x150|300x300|600x600)\./, `-${size}x${size}.`);
