import "server-only";
import sharp from "sharp";
import { Routes, type APIEmoji, type APIMessageComponentEmoji, type REST } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";

declare global {
	/** The bot's own emojis by name, known once they were synced with Discord. */
	var __discordEmojis: Map<string, string> | undefined;
}

/** White line icons (Tabler, 24 x 24) on a purple tile. The standard emoji stands in until Discord has the own one. */
const EMOJIS = {
	clips: ["🏆", "M8 21h8M12 17v4M7 4h10M17 4v8a5 5 0 0 1 -10 0v-8M3 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M17 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"],
	random: ["🎲", "M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2zM8.5 8.5v.01M15.5 8.5v.01M15.5 15.5v.01M8.5 15.5v.01M12 12v.01"],
	vote: ["🗳️", "M9 11l3 3l8 -8M20 12v6a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h9"],
	follow: ["🔔", "M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6M9 17v1a3 3 0 0 0 6 0v-1"],
	following: ["📋", "M3.5 5.5l1.5 1.5l2.5 -2.5M3.5 11.5l1.5 1.5l2.5 -2.5M3.5 17.5l1.5 1.5l2.5 -2.5M11 6h9M11 12h9M11 18h9"],
	unfollow: ["🔕", "M9.346 5.353c.21 -.129 .428 -.246 .654 -.353a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3m-1 3h-13a4 4 0 0 0 2 -3v-3a6.996 6.996 0 0 1 1.273 -3.707M9 17v1a3 3 0 0 0 6 0v-1M3 3l18 18"],
	menu: ["👆", "M8 13v-8.5a1.5 1.5 0 0 1 3 0v7.5M11 11.5v-2a1.5 1.5 0 0 1 3 0v2.5M14 10.5a1.5 1.5 0 0 1 3 0v1.5M17 11.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7l-.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47"],
	person: ["👤", "M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"],
	message: ["💬", "M8 9h8M8 13h6M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3z"],
	save: ["🎞️", "M19 8h-14M5 12h9M11 16h-6M15 16h6M18 13v6"],
	creators: ["🎥", "M15 10l4.553 -2.276a1 1 0 0 1 1.447 .894v6.764a1 1 0 0 1 -1.447 .894l-4.553 -2.276zM3 8a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z"],
	connect: ["🔗", "M7 12l5 5l-1.5 1.5a3.536 3.536 0 1 1 -5 -5zM17 12l-5 -5l1.5 -1.5a3.536 3.536 0 1 1 5 5zM3 21l2.5 -2.5M18.5 5.5l2.5 -2.5M10 11l-2 2M13 14l-2 2"],
	overlay: ["🎛️", "M12 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M4 6h8M16 6h4M6 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M4 12h2M10 12h10M15 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M4 18h11M19 18h1"],
	posts: ["✅", "M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M9 12l2 2l4 -4"],
	stats: ["📊", "M4 20h16M6 16v-4M12 16v-11M18 16v-7"],
	play: ["▶️", "M7 4v16l13 -8z"],
} as const satisfies Record<string, readonly [string, string]>;

export type BotEmoji = keyof typeof EMOJIS;

/** The version is part of the name: raise it after changing a drawing, because Discord cannot replace an image. */
const discordName = (name: string) => `clipify_${name}_1`;

export const emojiImage = (name: BotEmoji) =>
	sharp(
		Buffer.from(
			`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#b06cff"/><stop offset="1" stop-color="#5b21d6"/></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#g)"/><g transform="translate(4.5 4.5) scale(.96)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${EMOJIS[name][1]}"${name === "play" ? ' fill="#fff"' : ""}/></g></svg>`,
		),
	)
		.png()
		.toBuffer();

/** Uploads missing emojis to the bot's own Discord app. Messages fall back to standard emojis, so a failure never stops the bot. */
export async function syncDiscordEmojis(rest: REST, clientId: string) {
	const route = Routes.applicationEmojis(clientId);
	const load = async () => new Map(((await rest.get(route)) as { items: APIEmoji[] }).items.map(({ name, id }) => [name ?? "", id ?? ""]));
	try {
		const existing = await load();
		const missing = (Object.keys(EMOJIS) as BotEmoji[]).filter((name) => !existing.has(discordName(name)));
		// Another server may upload the same emoji at the same time, so the list decides in the end.
		const uploads = await Promise.allSettled(missing.map(async (name) => rest.post(route, { body: { name: discordName(name), image: `data:image/png;base64,${(await emojiImage(name)).toString("base64")}` } })));
		globalThis.__discordEmojis = missing.length ? await load() : existing;
		const failed = uploads.find((upload, index) => upload.status === "rejected" && !globalThis.__discordEmojis?.has(discordName(missing[index])));
		if (failed?.status === "rejected") throw failed.reason;
	} catch (error) {
		captureUnexpectedError(error, "discord-bot", "sync-emojis");
	}
}

/** For message text. */
export function emoji(name: BotEmoji) {
	const id = globalThis.__discordEmojis?.get(discordName(name));
	return id ? `<:${discordName(name)}:${id}>` : EMOJIS[name][0];
}

/** For buttons. */
export function buttonEmoji(name: BotEmoji): APIMessageComponentEmoji {
	const id = globalThis.__discordEmojis?.get(discordName(name));
	return id ? { id, name: discordName(name) } : { name: EMOJIS[name][0] };
}
