import type { CardOf, RecapCard, RecapClipRef } from "@lib/clipped/types";

/**
 * How long each card moves, in milliseconds. The scenes animate with these numbers and
 * autoplay waits for them, so every card rests for the same moment before the next one.
 */
const REST = 3200;
/** The slowest entrance that every card has: its title and text rising in. */
const ENTRANCE = 1000;

export const yearTiming = { start: 700, flight: 1000, length: 6500, glow: 520 };
export const growthTiming = { delay: 400, row: 140, count: 1300 };
export const warmUpTiming = { start: 500, perBar: 70, rise: 900, steps: 130, tick: 33 };
export const highlightsTiming = { run: 440, hold: 64, settle: 24, rewind: 70, tick: 1000 / 60, start: 600 };
export const quietTiming = { tick: 240, pause: 5, start: 600 };
export const rushTiming = { tick: 70, start: 600 };
export const bestNightTiming = { start: 500, perRow: 130, perClip: 60, pop: 380 };
export const concentrationTiming = { start: 500, perClip: 130, rest: 1600 };

/** An award turns over its card, then the ranking comes in. */
export const awardsTiming = { flip: 500, ranking: 1300, perPlace: 90 };

/** The scrubber waits until every bar stands. */
export const warmUpSweep = (bars: number) => warmUpTiming.start + bars * warmUpTiming.perBar + warmUpTiming.rise;

/** Long lists roll in faster. The number moves when a clip has landed, not when it sets off. */
export const noobTiming = (titles: number) => ({ start: 700, interval: Math.min(520, 8000 / titles), landing: 240 });

/** A crew of any size gathers in about two seconds, and the others follow. */
export const crewTiming = (shown: number) => {
	const start = 500;
	const interval = Math.min(110, 2000 / shown);
	return { start, interval, others: start + shown * interval + 300 };
};

const seconds = (clip: RecapClipRef) => Math.max(5, clip.duration);
/** When each person of the big moment shows up, as a share of the clip. Long clips do not hold them back. */
export function momentMarks(card: CardOf<"moment">, shown: number) {
	const takes = card.takes.slice(0, shown);
	const length = Math.max(1, takes.at(-1)!.after);
	const last = Math.min(14, seconds(card.clip) * 0.8);
	return takes.map((take) => (1 + (last - 1) * (take.after / length)) / seconds(card.clip));
}

function motion(card: RecapCard): number {
	switch (card.id) {
		// The clip itself is the show. Nobody has to sit through a whole minute of it.
		case "opener":
			return Math.min(16, seconds(card.clip)) * 1000;
		case "first-year":
			return Math.min(16, seconds(card.firstClip)) * 1000;
		case "moment":
			return Math.min(14, seconds(card.clip) * 0.8) * 1000 + 1000;
		case "year":
			return yearTiming.start + yearTiming.flight + yearTiming.length + yearTiming.glow;
		case "growth":
			return growthTiming.delay + growthTiming.row + growthTiming.count;
		case "warm-up":
			return warmUpSweep(card.bins.length) + warmUpTiming.steps * warmUpTiming.tick;
		case "highlights":
			return highlightsTiming.start + (highlightsTiming.run + highlightsTiming.hold * card.peaks.length + highlightsTiming.settle + highlightsTiming.rewind) * highlightsTiming.tick;
		case "quiet-half-hour":
			return quietTiming.start + (card.bins.length + quietTiming.pause) * quietTiming.tick;
		case "rush-hour":
			return rushTiming.start + card.bins.length * rushTiming.tick + 900;
		case "best-night":
			return bestNightTiming.start + 7 * bestNightTiming.perRow + 10 * bestNightTiming.perClip + bestNightTiming.pop;
		case "category-gap":
			return 1800;
		case "noob-counter": {
			const { start, interval, landing } = noobTiming(card.titles.length);
			return start + card.titles.length * interval + landing;
		}
		case "concentration":
			return concentrationTiming.start + card.topViews.length * concentrationTiming.perClip + concentrationTiming.rest;
		case "core-crew":
			return crewTiming(card.names.length).others + 700;
		// Cards full of people are read, not watched.
		case "roles":
			return 1500;
		case "thanks":
			return Math.min(14_000, 2000 + card.names.length * 200);
	}
}

/** How long autoplay stays on a card. */
export const cardDuration = (card: RecapCard) => Math.round(Math.max(ENTRANCE, motion(card)) + REST);
export const awardDuration = (places: number) => awardsTiming.ranking + places * awardsTiming.perPlace + ENTRANCE + REST;
