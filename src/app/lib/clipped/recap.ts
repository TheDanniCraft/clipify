import { MIN_NOMINEES, type ClippedRecap, type ClockBin, type CommunityRole, type RecapCard, type RecapClip, type RecapClipRef, type RecapGames, type RecapStats } from "./types";
import { mentions, teasingRank, teasingWord } from "./teasing";

const DAY_MS = 86_400_000;
const STREAM_DAY_SHIFT_MS = 6 * 3_600_000;
const MOMENT_GAP_MS = 90_000;
const MIN_ROLE_CLIPS = 8;

/** `year` is the recap year a clip belongs to. */
type Placed = RecapClip & { time: number; year: number; day: string; weekday: number; minute: number };

export function median(values: number[]) {
	if (!values.length) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = sorted.length >> 1;
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const average = (values: number[]) => (values.length ? sum(values) / values.length : 0);

function groupBy<T, K>(items: T[], key: (item: T) => K) {
	const groups = new Map<K, T[]>();
	for (const item of items) {
		const group = groups.get(key(item));
		if (group) group.push(item);
		else groups.set(key(item), [item]);
	}
	return groups;
}

/** Highest score wins; ties go to the first entry, so results stay deterministic. */
function best<T>(items: T[], score: (item: T) => number) {
	let winner: T | undefined;
	for (const item of items) if (winner === undefined || score(item) > score(winner)) winner = item;
	return winner;
}

/** The newest recap. Raising it starts the next season; public recaps of earlier years stay available. */
export const CLIPPED_YEAR = 2026;
export const FIRST_CLIPPED_YEAR = 2026;
/** The recap is announced from the day after its period until the end of January. */
export const isClippedSeason = (now: Date) => now >= new Date(CLIPPED_YEAR, 11, 1) && now < new Date(CLIPPED_YEAR + 1, 1, 1);

/**
 * A recap covers twelve finished months, December to November, so it can come out in early
 * December without a half-empty last month. The next recap starts where this one ends.
 */
export const recapPeriod = (year: number) => ({ from: `${year - 1}-12-01`, to: `${year}-11-30` });

/** Wall-clock values in the creator's timezone. A stream day runs from 06:00 to 06:00. */
function createPlacer(timeZone: string) {
	const format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
	const wallClock = (time: number) => {
		const parts = Object.fromEntries(format.formatToParts(time).map((part) => [part.type, part.value]));
		return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
	};
	return (clip: RecapClip): Placed => {
		const time = Date.parse(clip.createdAt);
		const wall = new Date(wallClock(time));
		const shifted = new Date(wall.getTime() - STREAM_DAY_SHIFT_MS);
		return { ...clip, time, year: shifted.getUTCFullYear() + (shifted.getUTCMonth() === 11 ? 1 : 0), day: shifted.toISOString().slice(0, 10), weekday: shifted.getUTCDay(), minute: wall.getUTCHours() * 60 + wall.getUTCMinutes() };
	};
}

const reference = (clip: RecapClip): RecapClipRef => ({ id: clip.id, title: clip.title, url: clip.url, clipperName: clip.clipperName, createdAt: clip.createdAt, views: clip.views, duration: clip.duration, thumbnailUrl: clip.thumbnailUrl });

/** Minutes since 06:00, so a stream that runs past midnight stays in order. */
const streamMinute = (minute: number) => (minute - 360 + 1440) % 1440;

export function regularWeekdays(clips: Pick<Placed, "day" | "weekday">[]) {
	const days = new Map(clips.map((clip) => [clip.day, clip.weekday]));
	const counts = new Map<number, number>();
	for (const weekday of days.values()) counts.set(weekday, (counts.get(weekday) ?? 0) + 1);
	return [...counts].filter(([, count]) => count / days.size >= 0.15).map(([weekday]) => weekday);
}

function groupMoments(clips: Placed[]) {
	const moments: Placed[][] = [];
	for (const clip of clips) {
		const current = moments.at(-1);
		if (current && clip.time - current.at(-1)!.time < MOMENT_GAP_MS) current.push(clip);
		else moments.push([clip]);
	}
	return moments;
}

const clipperCount = (clips: Placed[]) => new Set(clips.map((clip) => clip.clipperId)).size;

function clockBins(clips: Placed[], size: number) {
	const bins = Array.from({ length: 1440 / size }, () => 0);
	for (const clip of clips) bins[Math.floor(streamMinute(clip.minute) / size)]++;
	return bins;
}
const binMinute = (index: number, size: number) => (index * size + 360) % 1440;

/** Trims the empty ends of the day so the chart only shows usual stream hours. */
function usualHours(bins: number[], size: number): ClockBin[] {
	const floor = Math.max(...bins) * 0.1;
	const first = bins.findIndex((count) => count >= floor);
	const last = bins.findLastIndex((count) => count >= floor);
	return bins.slice(first, last + 1).map((count, offset) => ({ minute: binMinute(first + offset, size), count }));
}

function quietHalfHour(clips: Placed[]): RecapCard | null {
	const weekdays = regularWeekdays(clips);
	const regular = clips.filter((clip) => weekdays.includes(clip.weekday));
	const bins = clockBins(regular, 30);
	const perWeekday = weekdays.map((weekday) =>
		clockBins(
			regular.filter((clip) => clip.weekday === weekday),
			30,
		),
	);
	const candidates = bins.flatMap((count, index) => {
		if (index === 0 || index === bins.length - 1) return [];
		const neighbour = Math.min(bins[index - 1], bins[index + 1]);
		if (neighbour < 10 || count > neighbour / 2) return [];
		if (!perWeekday.every((day) => day[index] < day[index - 1] && day[index] < day[index + 1])) return [];
		return [{ index, ratio: count / neighbour }];
	});
	const quietest = best(candidates, (candidate) => -candidate.ratio);
	if (!quietest) return null;
	const { index } = quietest;
	const inWindow = regular.filter((clip) => Math.floor(streamMinute(clip.minute) / 30) === index);
	return {
		id: "quiet-half-hour",
		minute: binMinute(index, 30),
		count: bins[index],
		before: bins[index - 1],
		after: bins[index + 1],
		weekdays: weekdays.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)),
		daysWithClip: new Set(inWindow.map((clip) => clip.day)).size,
		streamDays: new Set(regular.map((clip) => clip.day)).size,
		bins: usualHours(bins, 30),
	};
}

function rushHour(clips: Placed[]): RecapCard {
	const quarters = clockBins(clips, 15);
	const index = quarters.indexOf(Math.max(...quarters));
	return { id: "rush-hour", minute: binMinute(index, 15), count: quarters[index], bins: usualHours(quarters, 15) };
}

function bestNight(clips: Placed[]): RecapCard | null {
	const weekdays = regularWeekdays(clips);
	const groups = groupBy(clips, (clip) => clip.weekday);
	const nights = [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
		const group = groups.get(weekday) ?? [];
		const days = new Set(group.map((clip) => clip.day)).size;
		return { weekday, days, perDay: days ? group.length / days : 0 };
	});
	// One wild Sunday is not a habit, so only regular weekdays can carry the headline.
	const regular = nights.filter((night) => weekdays.includes(night.weekday) && night.days >= 8);
	const most = best(regular, (night) => night.days);
	const top = best(regular, (night) => night.perDay);
	if (!most || !top || most.weekday === top.weekday || most.days === top.days || top.perDay < most.perDay * 1.4) return null;
	return { id: "best-night", most: most.weekday, best: top.weekday, nights };
}

/** Stream positions were only saved from autumn 2026 on, so the copy says "about half" and names no number of clips. */
function warmUp(clips: Placed[]): RecapCard | null {
	const placed = clips.filter((clip) => clip.vodOffset !== null);
	const offsets = placed.map((clip) => clip.vodOffset!);
	if (offsets.length < 15 || new Set(placed.map((clip) => clip.day)).size < 3) return null;
	const size = 1800;
	const bins = Array.from({ length: Math.min(24, Math.floor(Math.max(...offsets) / size) + 1) }, () => 0);
	for (const offset of offsets) if (bins[Math.floor(offset / size)] !== undefined) bins[Math.floor(offset / size)]++;
	const counted = sum(bins);
	const spans = bins.flatMap((_, from) => {
		let clipsInside = 0;
		const to = bins.findIndex((count, index) => index >= from && (clipsInside += count) * 2 >= counted) + 1;
		return to ? [{ from, to, clipsInside }] : [];
	});
	const busiest = best(spans, (span) => span.clipsInside / counted - (span.to - span.from))!;
	// Clips from the start on are not a surprise worth a card.
	return busiest.from < 2 ? null : { id: "warm-up", from: busiest.from, to: busiest.to, bins };
}

/** The night with the most clips. The more watched one wins between equal nights. */
function highlights(clips: Placed[]): RecapCard | null {
	const nights = [...groupBy(clips, (clip) => clip.day).values()];
	const views = (group: Placed[]) => sum(group.map((clip) => clip.views));
	const [top] = nights.sort((a, b) => b.length - a.length || views(b) - views(a) || a[0].day.localeCompare(b[0].day));
	// Two clips are not a night to look back on.
	if (nights.length < 8 || top.length < 3) return null;
	const all = [...top].sort((a, b) => a.time - b.time).map((clip, index) => ({ ...reference(clip), minute: clip.minute, nth: index + 1 }));
	// A huge night shows a sample of its clips, and always its most watched one.
	const sample = new Set([...sampleEvenly(all, 13), best(all, (clip) => clip.views)]);
	return { id: "highlights", day: top[0].day, clips: all.length, night: all.length > 14 ? all.filter((clip) => sample.has(clip)) : all };
}

function categories(clips: Placed[], games: RecapGames) {
	return [...groupBy(clips, (clip) => clip.gameId)].flatMap(([gameId, group]) => (gameId && games[gameId] ? [{ ...games[gameId], clips: group.length, averageViews: average(group.map((clip) => clip.views)) }] : [])).sort((a, b) => b.clips - a.clips);
}

function recapStats(clips: Placed[], games: RecapGames, from: string): RecapStats {
	const week = (clip: Placed) => Math.floor((Date.parse(clip.day) - Date.parse(from)) / (7 * DAY_MS));
	let weekStreak = 0;
	let current = 0;
	let previous = -2;
	for (const index of [...new Set(clips.map(week))].sort((a, b) => a - b)) {
		current = index === previous + 1 ? current + 1 : 1;
		previous = index;
		weekStreak = Math.max(weekStreak, current);
	}
	const hours = clockBins(clips, 60);
	const months = groupBy(clips, (clip) => clip.day.slice(0, 7));
	return {
		views: sum(clips.map((clip) => clip.views)),
		seconds: Math.round(sum(clips.map((clip) => clip.duration))),
		weekStreak,
		peakMinute: binMinute(hours.indexOf(Math.max(...hours)), 60),
		months: Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(Number(from.slice(0, 4)), 11 + index, 1)).toISOString().slice(0, 7)).map((month) => ({ month, clips: months.get(month)?.length ?? 0 })),
		categories: categories(clips, games).slice(0, 5),
		topClips: [...clips]
			.sort((a, b) => b.views - a.views || a.time - b.time)
			.slice(0, 5)
			.map(reference),
	};
}

function categoryGap(clips: Placed[], games: RecapGames): RecapCard | null {
	const averageViews = average(clips.map((clip) => clip.views));
	const all = categories(clips, games);
	const usual = all[0];
	const gap = best(
		all.filter((category) => category !== usual && category.clips >= 3 && category.averageViews >= averageViews * 1.5),
		(category) => category.averageViews,
	);
	return usual && gap && averageViews > 0 ? { id: "category-gap", usual, gap, averageViews } : null;
}

function biggestMoment(clips: Placed[]): RecapCard | null {
	// Most people first; between equal crowds, the moment more viewers watched.
	const moment = best(groupMoments(clips), (group) => clipperCount(group) + 1 - 1 / (1 + sum(group.map((clip) => clip.views))));
	if (!moment || clipperCount(moment) < 3) return null;
	const takes = [...groupBy(moment, (clip) => clip.clipperId).values()].map(([clip]) => ({ clipperName: clip.clipperName, title: clip.title, after: Math.round((clip.time - moment[0].time) / 1000) }));
	return { id: "moment", clip: reference(best(moment, (clip) => clip.views)!), takes, clippers: clipperCount(moment) };
}

/** Works for channels of any size, also when the streamer never clips. */
function coreCrew(community: Placed[]): RecapCard | null {
	const people = [...groupBy(community, (clip) => clip.clipperId).values()].sort((a, b) => b.length - a.length || a[0].time - b[0].time);
	if (people.length < 15) return null;
	let clips = 0;
	const crew = people.slice(0, people.findIndex((group) => (clips += group.length) >= community.length / 2) + 1);
	// By name on purpose: this is a group of people, not a ranking.
	const names = (groups: Placed[][]) => groups.map((group) => group.at(-1)!.clipperName).sort((a, b) => a.localeCompare(b));
	// When it takes a third of everyone, there is no core to talk about.
	if (crew.length > people.length / 3) return null;
	return { id: "core-crew", people: crew.length, clippers: people.length, clips, total: community.length, names: names(crew.slice(0, 200)), others: names(people.slice(crew.length)).slice(0, 140) };
}

function concentration(clips: Placed[]): RecapCard | null {
	const ordered = [...clips].sort((a, b) => b.views - a.views || a.time - b.time);
	const views = sum(ordered.map((clip) => clip.views));
	if (!views) return null;
	const top = ordered.slice(0, 10);
	return {
		id: "concentration",
		share: sum(top.map((clip) => clip.views)) / views,
		views,
		clips: clips.length,
		top: top.map(reference),
		others: ordered
			.slice(10)
			.flatMap((clip) => clip.thumbnailUrl ?? [])
			.slice(0, 45),
	};
}

/** Clips spread evenly over the list, oldest first. */
const sampleEvenly = <T>(items: T[], amount: number) => (items.length <= amount ? items : Array.from({ length: amount }, (_, index) => items[Math.floor((index * (items.length - 1)) / (amount - 1))]));

const STREAM_TITLE_LENGTH = 30;
const MIN_TEASING_TITLES = 3;

function noobCounter(community: Placed[], creatorName: string): RecapCard | null {
	const seen = new Set<string>();
	const hits = community.flatMap((clip) => {
		// Twitch fills in the title of the stream. A long title that comes back is that one, and not five people teasing.
		const same = clip.title.trim().toLowerCase();
		if (same.length > STREAM_TITLE_LENGTH && seen.has(same)) return [];
		seen.add(same);
		// A channel name such as "Robot_Bot" would otherwise match its own titles.
		const title = clip.title.replace(new RegExp(creatorName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), "");
		const found = teasingWord(title, clip.language);
		return found ? [{ id: clip.id, title: clip.title, clipperName: clip.clipperName, word: found.form, base: found.word }] : [];
	});
	if (hits.length < MIN_TEASING_TITLES) return null;
	const words = [...groupBy(hits, (hit) => hit.base)].sort((a, b) => b[1].length - a[1].length || teasingRank(a[0]) - teasingRank(b[0])).map(([word]) => word);
	// Only the words named in the headline count towards its number.
	const named = words.slice(0, 3);
	const counted = hits.filter((hit) => named.includes(hit.base));
	return counted.length < MIN_TEASING_TITLES
		? null
		: {
				id: "noob-counter",
				count: counted.length,
				words: named,
				titles: sampleEvenly(
					counted.map(({ id, title, clipperName, word }, index) => ({ id, title, clipperName, word, nth: index + 1 })),
					24,
				),
			};
}

/** How many awards a recap gives out. The share picture has room for as many. */
const MAX_ROLES = 8;

/** Always the same shuffle for the same people, so a saved recap and a fresh one ask the same. */
const shuffleKey = (text: string) => [...text].reduce((hash, letter) => Math.imul(hash ^ letter.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261);

/**
 * Each role has exactly one true holder: the runner-up would make the claim false.
 * Everyone gets their first role here before anyone gets a second one, and nobody gets three.
 */
function communityRoles(community: Placed[], earlier: Placed[], creatorName: string): CommunityRole[] {
	const people = [...groupBy(community, (clip) => clip.clipperId)].map(([id, clips]) => ({ id, clips, name: clips.at(-1)!.clipperName, days: new Set(clips.map((clip) => clip.day)) }));
	const frequent = people.filter((person) => person.clips.length >= MIN_ROLE_CLIPS);
	const won: { holders: typeof people; role: CommunityRole }[] = [];
	const nameOf = (person: (typeof people)[number]) => person.name;
	const give = (key: CommunityRole["key"], ranked: { holders: typeof people; value: number; total?: number }[]) => {
		const [{ holders, value, total }] = ranked;
		const ranking = ranked.slice(0, 6).map((entry) => ({ names: entry.holders.map(nameOf), value: entry.value, total: entry.total }));
		// The wrong answers come from the same ranking, so every nominee has a place in it. Someone level with the winner would not be wrong.
		const wrong = ranking
			.filter((entry) => entry.value !== value)
			.sort((a, b) => shuffleKey(key + a.names.join()) - shuffleKey(key + b.names.join()))
			.slice(0, 4);
		const options = [ranking[0], ...wrong].map(({ names }) => [...names].sort((a, b) => a.localeCompare(b))).sort((a, b) => a.join().localeCompare(b.join()));
		won.push({ holders, role: { key, names: holders.map(nameOf), value, total, options, ranking } });
	};

	const lastBefore = new Map<string, number>();
	for (const clip of earlier) lastBefore.set(clip.clipperId, Math.max(lastBefore.get(clip.clipperId) ?? 0, clip.time));
	const returning = people.flatMap((person) => (lastBefore.has(person.id) ? [{ person, days: Math.floor((person.clips[0].time - lastBefore.get(person.id)!) / DAY_MS) }] : []));
	const pairs = frequent.flatMap((a, index) =>
		frequent.slice(index + 1).flatMap((b) => {
			const shared = [...a.days].filter((day) => b.days.has(day)).length;
			// Out of all days either of them clipped, or the two busiest viewers would win every year.
			return shared >= 5 ? [{ holders: [a, b], value: Math.round((1000 * shared) / (a.days.size + b.days.size - shared)) / 10, total: shared }] : [];
		}),
	);
	pairs.sort((a, b) => b.value - a.value || b.total - a.total);
	if (pairs.length) give("never-alone", pairs);

	// Unnamed clips carry the stream title. Counting every title once keeps "playing with Max" from winning on its own.
	const named = frequent.filter((person) => person.name.length >= 4 && person.name.toLowerCase() !== creatorName.toLowerCase()).map((person) => ({ person, count: new Set(community.filter((clip) => clip.clipperId !== person.id && mentions(clip.title, person.name)).map((clip) => clip.title.trim().toLowerCase())).size }));
	const ranked = (entries: { person: (typeof people)[number]; count: number }[]) => [...entries].sort((a, b) => b.count - a.count || b.person.clips.length - a.person.clips.length).map(({ person, count }) => ({ holders: [person], value: count }));
	const stars = ranked(named);
	if (stars.length && stars[0].value >= 3) give("main-character", stars);

	const by = (key: CommunityRole["key"], score: (person: (typeof people)[number]) => number, details: (person: (typeof people)[number]) => Pick<CommunityRole, "value" | "total"> = (person) => ({ value: score(person) })) =>
		give(
			key,
			[...frequent].sort((a, b) => score(b) - score(a)).map((person) => ({ holders: [person], ...details(person) })),
		);
	const views = (person: (typeof people)[number]) => median(person.clips.map((clip) => clip.views));
	const length = (person: (typeof people)[number]) => average(person.clips.map((clip) => clip.duration));
	const clock = (person: (typeof people)[number]) => median(person.clips.map((clip) => streamMinute(clip.minute)));
	const atClock = (person: (typeof people)[number]) => ({ value: (Math.round(clock(person)) + 360) % 1440 });
	// These compare clippers with each other, so they need more than one candidate.
	const isComparable = frequent.length >= 2;
	if (isComparable) {
		by(
			"trigger-happy",
			(person) => person.clips.length,
			(person) => ({ value: person.clips.length, total: views(person) }),
		);
		by("sharpshooter", views, (person) => ({ value: views(person), total: person.clips.length }));
	}
	const rookies = ranked(frequent.filter((person) => !lastBefore.has(person.id)).map((person) => ({ person, count: person.clips.length })));
	// In the first year of a library everybody is new.
	if (rookies.length && earlier.length) give("rookie", rookies);
	if (isComparable) {
		by("storyteller", length);
		by(
			"short-and-sweet",
			(person) => -length(person),
			(person) => ({ value: length(person) }),
		);
		// The latest clipper of an afternoon stream is not a night owl: 23:00 at the earliest.
		if (Math.max(...frequent.map(clock)) >= 17 * 60) by("night-owl", clock, atClock);
		by("early-bird", (person) => -clock(person), atClock);
		const games = (person: (typeof people)[number]) => new Set(person.clips.flatMap((clip) => clip.gameId ?? [])).size;
		if (Math.max(...frequent.map(games)) >= 3) by("all-rounder", games);
	}
	const away = ranked(returning.map(({ person, days }) => ({ person, count: days })));
	if (away.length && away[0].value >= 365) give("welcome-back", away);

	const firsts = new Map<string, number>();
	for (const moment of groupMoments(community)) if (clipperCount(moment) >= 2) firsts.set(moment[0].clipperId, (firsts.get(moment[0].clipperId) ?? 0) + 1);
	const quickest = ranked(frequent.map((person) => ({ person, count: firsts.get(person.id) ?? 0 })));
	if (quickest.length && quickest[0].value >= 2) give("first-on-the-scene", quickest);

	if (isComparable) by("always-there", (person) => person.days.size);
	// An award with too few nominees can't be voted on, so it only fills in where no other can be either.
	const open = won.filter(({ role }) => role.options.length >= MIN_NOMINEES);
	const pool = open.length ? open : won;
	const given = new Map<string, number>();
	const picked = new Set<CommunityRole>();
	for (const limit of [1, 2]) {
		for (const { holders, role } of pool) {
			if (picked.size === MAX_ROLES || picked.has(role) || holders.some((person) => (given.get(person.id) ?? 0) >= limit)) continue;
			picked.add(role);
			for (const person of holders) given.set(person.id, (given.get(person.id) ?? 0) + 1);
		}
	}
	return won.flatMap(({ role }) => (picked.has(role) ? [role] : []));
}

export function buildClippedRecap(input: { clips: RecapClip[]; creator: ClippedRecap["creator"]; timeZone: string; year: number; games?: RecapGames }): ClippedRecap {
	const { creator, timeZone, year, games = {} } = input;
	const place = createPlacer(timeZone);
	const all = input.clips
		.filter((clip) => Number.isFinite(Date.parse(clip.createdAt)))
		.map(place)
		.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
	const clips = all.filter((clip) => clip.year === year);
	const { from, to } = recapPeriod(year);
	const recap: ClippedRecap = { year, from, to, timeZone, creator, avatars: {}, stats: null, cards: [] };
	if (!clips.length) return recap;

	const earlier = all.filter((clip) => clip.year < year);
	const previous = all.filter((clip) => clip.year === year - 1);
	const isOwn = (clip: Placed) => clip.clipperId === creator.id;
	const community = clips.filter((clip) => !isOwn(clip));
	const known = new Set(earlier.map((clip) => clip.clipperId));
	const newcomers = new Set(community.map((clip) => clip.clipperId).filter((id) => !known.has(id)));
	const days: Record<string, number> = {};
	const titles: Record<string, string> = {};
	for (const [day, group] of groupBy(clips, (clip) => clip.day)) {
		days[day] = group.length;
		titles[day] = best(group, (clip) => clip.views)!.title;
	}
	const small = clips.length < 100;
	const cards: (RecapCard | null)[] = [];

	cards.push({ id: "opener", clip: reference(best(clips, (clip) => clip.views)!) });
	cards.push({ id: "year", clips: clips.length, clippers: clipperCount(clips), streamDays: Object.keys(days).length, firstTimers: newcomers.size, days, titles });
	if (!earlier.length) cards.push({ id: "first-year", clips: clips.length, firstClip: reference(clips[0]) });
	else if (previous.length && (clips.length >= previous.length * 1.5 || clipperCount(clips) >= clipperCount(previous) + 3)) cards.push({ id: "growth", clips: [previous.length, clips.length], clippers: [clipperCount(previous), clipperCount(clips)] });

	if (clips.length >= 20) {
		cards.push(warmUp(clips), highlights(clips));
		cards.push(quietHalfHour(clips) ?? (small ? null : rushHour(clips)));
		cards.push(bestNight(clips), categoryGap(clips, games), biggestMoment(clips), noobCounter(community, creator.name));
		if (!small) cards.push(concentration(clips));
		cards.push(coreCrew(community));
		const roles = communityRoles(community, earlier, creator.name);
		if (roles.length >= 3) cards.push({ id: "roles", roles });
	}
	if (community.length) {
		const names = [...groupBy(community, (clip) => clip.clipperId).values()].map((group) => group.at(-1)!.clipperName);
		cards.push({ id: "thanks", names: names.sort((a, b) => a.localeCompare(b)), clips: community.length });
	}
	recap.stats = recapStats(clips, games, from);
	recap.cards = cards.filter((card): card is RecapCard => card !== null);
	return recap;
}
