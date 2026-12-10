import type { RecapClip, RecapGames } from "./types";

/**
 * An invented channel for working on Clipped without an account. It is shaped like
 * the reference channel in the spec (about 670 clips, 155 clippers, streams on
 * Tuesday, Thursday and Friday) and contains no real people or clips.
 */
export const SAMPLE_CREATOR = { id: "sample", name: "NovaPlays", avatarUrl: "https://static-cdn.jtvnw.net/user-default-pictures-uv/de130ab0-def7-11e9-b668-784f43822e80-profile_image-300x300.png" };
export const SAMPLE_TIME_ZONE = "Europe/Berlin";
const artwork = (id: number) => `https://static-cdn.jtvnw.net/ttv-boxart/${id}-285x380.jpg`;
export const SAMPLE_GAMES: RecapGames = { "1": { name: "Counter-Strike 2", artworkUrl: artwork(32399) }, "2": { name: "Just Chatting", artworkUrl: artwork(509658) }, "3": { name: "Minecraft", artworkUrl: artwork(27471) }, "4": { name: "Among Us", artworkUrl: artwork(510218) } };

const FIRST = ["pixel", "lumi", "turbo", "waffle", "echo", "mango", "frost", "biscuit", "comet", "pogo", "velvet", "noodle", "rusty", "orbit", "kiwi", "static"];
const LAST = ["fox", "otter", "goblin", "raven", "toast", "panda", "wizard", "moth", "llama", "gecko"];
const TITLES = ["how did that work", "one tap", "chat made me do it", "the timing", "absolutely not", "he did not see that coming", "1v4 for the half", "wrong button", "that was on purpose", "the door again", "clip it", "no way", "perfect smoke", "grandma reacts", "keyboard down", "ace but at what cost", "the laugh", "who left the stove on"];

/** `scale` 1 is the reference channel. More makes it as many times busier, with as many more people. */
export function createSampleClips(year: number, scale = 1): RecapClip[] {
	let seed = 20_26;
	const random = () => {
		seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
		return seed / 4_294_967_296;
	};
	const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
	const people = Array.from({ length: scale }, (_, round) => FIRST.flatMap((first, row) => LAST.map((last, column) => ({ id: `viewer-${row}-${column}${round ? `-${round}` : ""}`, name: `${first}${last}${round || ""}` }))).slice(0, 154)).flat();
	const clips: RecapClip[] = [];
	const add = (time: number, person: { id: string; name: string }, values: Partial<RecapClip> = {}) => {
		const own = person.id === SAMPLE_CREATOR.id;
		clips.push({ id: `sample-${clips.length}`, title: pick(TITLES), url: "", clipperId: person.id, clipperName: person.name, createdAt: new Date(time).toISOString(), views: Math.floor(3 + random() ** 4 * (own ? 60 : 130)), duration: Math.round(own ? 24 + random() * 12 : 14 + random() * 22), gameId: random() < 0.82 ? "1" : random() < 0.7 ? "2" : "3", vodOffset: null, videoId: null, thumbnailUrl: "/landing-playback.png", ...values });
	};
	const day = (value: number) => new Date(value).getUTCDay();

	// Streams start around 18:30 local time and run for five to six hours.
	for (let date = Date.UTC(year - 1, 11, 2); date < Date.UTC(year, 11, 1); date += 86_400_000) {
		if (![2, 4, 5].includes(day(date)) || random() < (day(date) === 2 ? 0.02 : 0.14)) continue;
		const summer = date > Date.UTC(year, 2, 28) && date < Date.UTC(year, 9, 24);
		const start = date + (summer ? 16.5 : 17.5) * 3_600_000;
		const friday = day(date) === 5;
		// Like on a real channel, streams are only saved from autumn on. One of them went off.
		const saved = date > Date.UTC(year, 9, 20);
		const amount = scale * (date === Date.UTC(year, 10, 13) ? 23 : Math.round((friday ? 5 : 2.6) + random() * 2.6));
		for (let index = 0; index < amount; index++) {
			let offset = Math.floor((0.12 + 0.88 * random() ** 0.7) * 5.6 * 3600);
			const localHalfHour = Math.floor((18.5 * 3600 + offset) / 1800);
			if (localHalfHour === 41 && random() < 0.75) offset += random() < 0.5 ? 1800 : -1800;
			const regular = random() < 0.42;
			const person = random() < 0.03 ? SAMPLE_CREATOR : regular ? people[Math.floor(random() ** 1.6 * 16 * scale)] : pick(people);
			add(start + offset * 1000, person, {
				...(saved ? { vodOffset: offset, videoId: `stream-${date}` } : {}),
				...(person.id === "viewer-0-3" ? { duration: 55 + Math.round(random() * 5) } : {}),
				...(random() < 0.012 ? { title: pick(["lumifox was right", "ask lumifox", "lumifox called it", "LUMIFOX NO", "blame lumifox", "lumifox moment", "classic mangogoblin", "pixelraven pls"]) } : {}),
			});
		}
	}

	for (const [index, title] of ["certified bot moment", "noob gets lucky", "who gave this noob a sniper", "skill issue", "bot behaviour", "du Depp", "noob of the week", "actual bot", "skill issue (again)", "noob 1 - 0 wall", "bot walks into a door", "noob but make it art", "still a noob in summer", "bot diff"].entries()) add(Date.UTC(year, index % 11, 9 + index, 20, 12), people[(index * 11 + 5) % 150], { title });

	// Viewers who get named in titles by others.
	for (const [index, title] of ["lumifox did it again", "lumifox told you", "lumifox in shambles", "mangogoblin again", "mangogoblin explain this", "pixelraven saw it coming", "pixelraven no", "pixelotter was right", "pixelotter hello", "this one is for lumitoast", "pixelwizard pls"].entries()) {
		const named = clips.slice(40 + index * 47).find((clip) => !title.includes(clip.clipperName));
		if (named) named.title = title;
	}

	// Two friends who usually turn up together.
	const fridays = [...new Set(clips.map((clip) => clip.createdAt.slice(0, 10)))].filter((date) => day(Date.parse(date)) === 5).slice(0, 18);
	for (const [index, date] of fridays.entries()) for (const friend of index % 5 ? [people[52], people[67]] : [people[52]]) add(Date.parse(`${date}T20:${15 + index}:00Z`) + (friend === people[67] ? 47_000 : 0), friend);

	const momentAt = Date.UTC(year, 4, 15, 20, 47);
	for (const [index, take] of ["ACE WITH ONE BULLET LEFT", "i was there when it happened", "someone check on the other team", "job application video"].entries()) add(momentAt + index * 21_000, people[index * 7 + 2], { title: take, views: 212 - index * 40, gameId: "1" });
	add(Date.UTC(year, 8, 18, 21, 12), people[31], { title: "the chandelier incident", views: 1_284, duration: 38, gameId: "2" });
	for (let index = 0; index < 5; index++) add(Date.UTC(year, 2 + index, 6, 20, 10), pick(people), { title: pick(["order up", "the kitchen is on fire", "we said no onions"]), views: 90 + index * 24, gameId: "4" });

	// A quieter previous year, and one regular who was away for a long time.
	add(Date.UTC(year - 3, 2, 14, 19), people[40]);
	add(Date.UTC(year, 1, 20, 21, 30), people[40]);
	// Some of this year's regulars are new.
	const regulars = people.slice(0, 39).filter((_, index) => index < 10 || index > 15);
	for (let index = 0; index < 240; index++) add(Date.UTC(year - 1, 0, 5 + Math.floor(random() * 310), 19 + Math.floor(random() * 4), Math.floor(random() * 60)), random() < 0.03 ? SAMPLE_CREATOR : regulars[Math.floor(random() * regulars.length)]);
	return clips;
}

/** Twitch's own default profile pictures. */
const PICTURES = ["cdd517fe-def4-11e9-948e-784f43822e80", "ebe4cd89-b4f4-4cd9-adac-2f30151b4209", "13e5fa74-defa-11e9-809c-784f43822e80", "215b7342-def9-11e9-9a66-784f43822e80", "41780b5a-def8-11e9-94d9-784f43822e80", "75305d54-c7cc-40d1-bb9c-91fbe85943c7", "998f01ae-def8-11e9-b95c-784f43822e80", "ce57700a-def9-11e9-842d-784f43822e80", "de130ab0-def7-11e9-b668-784f43822e80", "dbdc9198-def8-11e9-8681-784f43822e80", "294c98b5-e34d-42cd-a8f0-140b72fba9b0", "ead5c8b2-a4c9-4724-b1dd-9f00b46cbd3d"];
export const sampleAvatars = (clips: RecapClip[]) => Object.fromEntries([...new Set(clips.map((clip) => clip.clipperName))].map((name, index) => [name, `https://static-cdn.jtvnw.net/user-default-pictures-uv/${PICTURES[(index * 5) % PICTURES.length]}-profile_image-300x300.png`]));
