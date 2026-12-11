import { teasingWord } from "@lib/clipped/teasing";
import { buildClippedRecap, isClippedSeason } from "@lib/clipped/recap";
import { cardDuration } from "@components/clipped/timing";
import { createSampleClips, SAMPLE_CREATOR, SAMPLE_GAMES, SAMPLE_TIME_ZONE } from "../../../support/clipped-sample";
import type { CardOf, RecapCard, RecapClip } from "@lib/clipped/types";

const creator = { id: "me", name: "Streamer", avatarUrl: null };
let nextId = 0;
const clip = (createdAt: string, values: Partial<RecapClip> = {}): RecapClip => ({ id: `clip-${nextId++}`, title: "a clip", url: "", clipperId: "ann", clipperName: "ann", createdAt, views: 10, duration: 30, gameId: null, vodOffset: null, videoId: null, thumbnailUrl: null, language: "en", ...values });
const build = (clips: RecapClip[], timeZone = "UTC", games = {}) => buildClippedRecap({ clips, creator, timeZone, year: 2026, games });
const card = <Id extends RecapCard["id"]>(cards: RecapCard[], id: Id) => cards.find((item): item is CardOf<Id> => item.id === id);

/** One clip per entry, spaced so that nothing groups into a moment. */
const spread = (count: number, values: (index: number) => Partial<RecapClip> = () => ({})) => Array.from({ length: count }, (_, index) => clip(new Date(Date.UTC(2026, 0, 6 + index, 20)).toISOString(), values(index)));

describe("Clipped recap", () => {
	it("is empty without clips from the recap year", () => {
		expect(build([clip("2025-06-01T20:00:00Z")]).cards).toEqual([]);
	});

	it("gives a small channel a short recap", () => {
		const { cards } = build([clip("2026-03-01T20:00:00Z"), clip("2026-03-02T20:00:00Z", { clipperId: "me", clipperName: "Streamer" })]);
		expect(cards.map((item) => item.id)).toEqual(["opener", "year", "first-year", "thanks"]);
		expect(card(cards, "thanks")).toMatchObject({ names: ["ann"], clips: 1 });
		expect(card(cards, "year")).toMatchObject({ clips: 2, clippers: 2, firstTimers: 1 });
	});

	it("announces the recap from December until the end of January", () => {
		expect([new Date(2026, 10, 30), new Date(2026, 11, 1), new Date(2027, 0, 31), new Date(2027, 1, 1)].map(isClippedSeason)).toEqual([false, true, true, false]);
	});

	it("covers December to November in the creator's timezone, and keeps a late stream on its own day", () => {
		const counted = (createdAt: string, timeZone = "UTC") => build([clip(createdAt)], timeZone).cards.length > 0;
		expect(build([])).toMatchObject({ from: "2025-12-01", to: "2026-11-30" });
		expect([counted("2025-12-01T12:00:00Z"), counted("2026-11-30T12:00:00Z")]).toEqual([true, true]);
		expect([counted("2025-11-30T12:00:00Z"), counted("2026-12-01T12:00:00Z")]).toEqual([false, false]);
		// The stream of 30 November 2026 runs past midnight.
		expect(counted("2026-12-01T02:00:00Z")).toBe(true);
		expect([counted("2025-12-01T05:30:00Z", "Europe/Berlin"), counted("2025-12-01T05:30:00Z")]).toEqual([true, false]);
		const year = card(build([clip("2026-03-03T22:00:00Z"), clip("2026-03-04T02:00:00Z")]).cards, "year");
		expect(year?.days).toEqual({ "2026-03-03": 2 });
	});

	it("needs three different people inside 90 seconds for a shared moment", () => {
		const moment = (third: string, at: string) => [...spread(20), clip("2026-07-01T20:00:00Z", { clipperId: "a", clipperName: "a" }), clip("2026-07-01T20:00:40Z", { clipperId: "b", clipperName: "b" }), clip(at, { clipperId: third, clipperName: third })];
		expect(card(build(moment("c", "2026-07-01T20:01:30Z")).cards, "moment")?.clippers).toBe(3);
		expect(card(build(moment("b", "2026-07-01T20:01:30Z")).cards, "moment")).toBeUndefined();
		expect(card(build(moment("c", "2026-07-01T20:02:10Z")).cards, "moment")).toBeUndefined();
	});

	it("uses stream positions even when only the latest streams were saved", () => {
		const saved = (days: number) => card(build([...spread(100), ...Array.from({ length: 15 }, (_, index) => clip(new Date(Date.UTC(2026, 10, 1 + (index % days), 20, index * 3)).toISOString(), { vodOffset: 7200 + index }))]).cards, "warm-up");
		expect(saved(3)).toMatchObject({ from: 4, to: 5, bins: [0, 0, 0, 0, 15] });
		expect(saved(1)).toBeUndefined();
	});

	it("finds the biggest night and keeps its clips in order", () => {
		// A single clip that went viral does not make a big night. Many clips do.
		const nights = spread(90, (index) => ({ views: index === 40 ? 5000 : 5, title: `clip ${index}` }));
		const more = [30, 20, 10].map((minutes) => ({ ...nights[10], id: `extra-${minutes}`, views: minutes, createdAt: new Date(Date.parse(nights[10].createdAt) + minutes * 60_000).toISOString() }));
		const found = card(build([...nights, ...more]).cards, "highlights");
		expect(found).toMatchObject({ day: nights[10].createdAt.slice(0, 10), clips: 4 });
		expect(found?.night.map(({ views, nth }) => [views, nth])).toEqual([
			[5, 1],
			[10, 2],
			[20, 3],
			[30, 4],
		]);
		expect(card(build(nights).cards, "highlights")).toBeUndefined();
		const huge = Array.from({ length: 40 }, (_, index) => ({ ...nights[10], id: `huge-${index}`, views: index === 21 ? 900 : 1, createdAt: new Date(Date.parse(nights[10].createdAt) + index * 60_000).toISOString() }));
		const sample = card(build([...nights, ...huge]).cards, "highlights")!;
		expect([sample.clips, sample.night.length, sample.night.some((clip) => clip.id === "huge-21")]).toEqual([41, 14, true]);
		expect(card(build(Array.from({ length: 20 }, (_, index) => clip(`2026-03-03T20:${10 + index}:00Z`))).cards, "highlights")).toBeUndefined();
	});

	it("adds up the numbers for the picture", () => {
		const weekly = [0, 7, 14, 28, 35].map((offset) => clip(new Date(Date.UTC(2026, 0, 6 + offset, 21)).toISOString(), { duration: 20, views: 4 }));
		expect(build(weekly).stats).toMatchObject({ views: 20, seconds: 100, weekStreak: 3, peakMinute: 1260 });
		expect(build(weekly).stats?.months.map((month) => month.clips)).toEqual([0, 3, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
	});

	it("shows every weekday, but only a regular one can be the best night", () => {
		// 30 Tuesdays with one clip, 15 Fridays with two, and one Sunday with nine.
		const at = (week: number, weekday: number, minute: number) => clip(new Date(Date.UTC(2026, 0, 4 + weekday + week * 7, 20, minute)).toISOString());
		const { cards } = build([...Array.from({ length: 30 }, (_, week) => at(week, 2, 0)), ...Array.from({ length: 30 }, (_, index) => at(index >> 1, 5, (index % 2) * 10)), ...Array.from({ length: 9 }, (_, index) => at(3, 0, index * 5))]);
		const found = card(cards, "best-night");
		expect(found).toMatchObject({ most: 2, best: 5 });
		expect(found?.nights.map((night) => [night.weekday, night.days])).toEqual([
			[1, 0],
			[2, 30],
			[3, 0],
			[4, 0],
			[5, 15],
			[6, 0],
			[0, 1],
		]);
	});

	it("finds the small group behind half of the clips", () => {
		const people = (index: number) => (index < 3 ? { clipperId: "me", clipperName: "Streamer" } : index < 50 ? { clipperId: `fan-${index % 3}`, clipperName: `fan-${index % 3}` } : { clipperId: `guest-${index}`, clipperName: `guest-${index}` });
		const { cards } = build(spread(90, people));
		expect(card(cards, "core-crew")).toMatchObject({ people: 3, clippers: 43, clips: 47, total: 87 });
	});

	it("keeps every card in the time limit, also for a channel with hundreds of regulars", () => {
		const { cards } = buildClippedRecap({ clips: createSampleClips(2026, 25), creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: 2026, games: SAMPLE_GAMES });
		const crew = card(cards, "core-crew")!;
		expect(crew.people).toBeGreaterThan(200);
		expect(crew.names).toHaveLength(200);
		// The biggest night plays through all of its clips, so it may take longer than the others.
		for (const item of cards) expect([item.id, cardDuration(item) >= 4000 && cardDuration(item) <= (item.id === "highlights" ? 30_000 : 20_000)]).toEqual([item.id, true]);
	});

	it.each([
		["de", "ich bin so DUMM", "dumm"],
		["es", "qué manco eres", "manco"],
		["it", "Che nabbo!", "nabbo"],
		["tr", "EZİK", "ezik"],
		["ru", "Какой НУБ", "нуб"],
		["ja", "本当に下手すぎる", "下手"],
		["ko", "진짜 허접이네", "허접"],
		["zh-hk", "你這個菜鳥", "菜鳥"],
		["ar", "انت نوب", "نوب"],
		["hi", "वह अनाड़ी है", "अनाड़ी"],
		["en", "Failed again", "failed"],
		["de", "SVEN WHIFFS", "whiffs"],
		["en", "Momo Monday // !rank !whiff !song", null],
		["de", "komplett lost", "lost"],
		["sw", "wewe ni noob", "noob"],
		[null, "total n00b", "n00b"],
		// Harmless in this language, or only a part of another word.
		["it", "manco per sogno", null],
		["en", "Lost Ark with friends", null],
		["en", "come play !noob !bot", null],
		["en", "Dumm und Dümmer", null],
		["ar", "رحلة الى الجنوب", null],
		["vi", "gàn dở", null],
	])("finds the teasing words of %s: %s", (language, title, word) => expect(teasingWord(title, language)?.form ?? null).toBe(word));

	it("counts teasing words as whole words and ignores the channel's own name", () => {
		const teased = (title: string) => card(buildClippedRecap({ clips: spread(20, (index) => ({ title: index < 6 ? title : "a clip" })), creator: { ...creator, name: "Mega Bot" }, timeZone: "UTC", year: 2026 }).cards, "noob-counter");
		expect(teased("what a NOOB!")).toMatchObject({ count: 6, words: ["noob"] });
		const many = card(build(spread(90, () => ({ title: "noob" }))).cards, "noob-counter")!;
		expect([many.count, many.titles.length, many.titles.at(-1)!.nth]).toEqual([90, 24, 90]);
		const mixed = ["was für ein Depp", "Bot", "ich bin dumm", "so dumm", "einfach nur dumm", "noob"];
		expect(card(build(spread(20, (index) => ({ title: mixed[index] ?? "dummer Zufall", language: "de" }))).cards, "noob-counter")).toMatchObject({ count: 5, words: ["dumm", "noob", "bot"] });
		const forms = ["whiff", "Whiffed it", "giga whiffs", "stop whiffing", "n00b", "noobs"];
		expect(card(build(spread(20, (index) => ({ title: forms[index] ?? "a clip" }))).cards, "noob-counter")).toMatchObject({ count: 6, words: ["whiff", "noob"], titles: expect.arrayContaining([expect.objectContaining({ title: "Whiffed it", word: "whiffed" })]) });
		const few = (count: number) => card(build(spread(20, (index) => ({ title: index < count ? "noob" : "a clip" }))).cards, "noob-counter")?.count;
		expect([few(2), few(3)]).toEqual([undefined, 3]);
		// The title of a stream is on many of its clips.
		expect(teased("Day 5 of the noob adventure, come and join")).toBeUndefined();
		expect(teased("both robots")).toBeUndefined();
		expect(teased("mega bot wins")).toBeUndefined();
	});

	it("gives everyone a role before anyone gets a second one, and none to the streamer", () => {
		const people = [
			{ clipperId: "me", clipperName: "Streamer", duration: 60, views: 900 },
			{ clipperId: "ann", clipperName: "ann", duration: 50, views: 5 },
			{ clipperId: "ben", clipperName: "ben", duration: 10, views: 5 },
			{ clipperId: "cem", clipperName: "cem", duration: 20, views: 50 },
			{ clipperId: "ann", clipperName: "ann", duration: 50, views: 5 },
		];
		const clips = spread(100, (index) => people[index % 5]);
		const roles = card(build(clips).cards, "roles")?.roles ?? [];
		const holders = roles.flatMap((role) => role.names);
		expect(roles.length).toBeGreaterThanOrEqual(3);
		expect(Math.max(...["ann", "ben", "cem"].map((name) => holders.filter((holder) => holder === name).length))).toBe(2);
		expect(holders).not.toContain("Streamer");
		expect(roles.map((role) => [role.key, role.names[0]])).toEqual([
			["trigger-happy", "ann"],
			["sharpshooter", "cem"],
			["storyteller", "ann"],
			["short-and-sweet", "ben"],
		]);
	});

	it("shows every type of insight for the sample channel", () => {
		const clips = createSampleClips(2026);
		const { cards } = buildClippedRecap({ clips, creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: 2026, games: SAMPLE_GAMES });
		expect(cards.map((item) => item.id)).toEqual(["opener", "year", "growth", "warm-up", "highlights", "quiet-half-hour", "best-night", "category-gap", "moment", "noob-counter", "concentration", "core-crew", "roles", "thanks"]);
		expect(card(cards, "quiet-half-hour")).toMatchObject({ minute: 1230, weekdays: [2, 4, 5] });
		expect(card(cards, "best-night")).toMatchObject({ most: 2, best: 5 });
	});

	it("leaves out the category twist for a channel that plays one game", () => {
		const clips = createSampleClips(2026).map((clip) => ({ ...clip, gameId: "1" }));
		expect(card(buildClippedRecap({ clips, creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: 2026, games: SAMPLE_GAMES }).cards, "category-gap")).toBeUndefined();
	});

	it("does not mistake a name in the stream title for a main character", () => {
		const people = ["maxwell", "anna", "bert"];
		const star = (title: (index: number) => string) => card(build(spread(60, (index) => ({ clipperId: people[index % 3], clipperName: people[index % 3], duration: 20 + (index % 3) * 10, views: 10 + (index % 3) * 10, title: title(index) }))).cards, "roles")?.roles.find((role) => role.key === "main-character");
		expect(star(() => "playing with maxwell")).toBeUndefined();
		expect(star((index) => `maxwell did it ${index}`)).toMatchObject({ names: ["maxwell"], value: 40 });
	});

	it("has eight awards for the sample channel, each with five people to guess from", () => {
		const roles = card(buildClippedRecap({ clips: createSampleClips(2026), creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: 2026, games: SAMPLE_GAMES }).cards, "roles")!.roles;
		expect(roles).toHaveLength(8);
		for (const role of roles) {
			expect(new Set(role.options.map((names) => names.join())).size).toBe(5);
			expect(role.options).toContainEqual([...role.names].sort());
			for (const names of role.options) expect(role.ranking.map((entry) => [...entry.names].sort())).toContainEqual([...names].sort());
			expect(role.ranking[0]).toMatchObject({ names: role.names, value: role.value });
			// Votes are for viewers: the streamer is never one of the options.
			expect(role.options.flat()).not.toContain(SAMPLE_CREATOR.name);
			for (const names of role.options) expect(names).toHaveLength(role.names.length);
		}
	});
});
