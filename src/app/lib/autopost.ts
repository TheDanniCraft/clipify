import { z } from "zod";
import { groupStreamMoments } from "./streamMoments";

export const autopostProviders = ["discord", "youtube", "tiktok", "instagram"] as const;
export type AutopostProvider = (typeof autopostProviders)[number];
export const autopostProviderSchema = z.enum(autopostProviders);
export const autopostModes = ["automatic", "approve"] as const;
export type AutopostMode = (typeof autopostModes)[number];

/** TikTok forbids apps to put their own logo on shared content (Content Sharing Guidelines). Elsewhere Free keeps the mark and Pro decides in the clip layout. */
export function showsClipifyMark(provider: AutopostProvider, proAccess: boolean, layoutMark = true) {
	return provider !== "tiktok" && (!proAccess || layoutMark);
}

/** TikTok requires a per post preview and consent, so it can never post without approval. */
export function allowedAutopostModes(provider: AutopostProvider): readonly AutopostMode[] {
	return provider === "tiktok" ? ["approve"] : autopostModes;
}

/** Twitch "Music" and "DJs": clips there are the most likely to be claimed or muted. */
export const MUSIC_CATEGORY_IDS = ["26936", "1669431183"] as const;

const templateText = z.string().trim().max(1000);
const hashtagList = z
	.array(
		z
			.string()
			.trim()
			.regex(/^#?[\p{L}\p{N}_]{1,40}$/u),
	)
	.max(10);
const templateFields = (hashtags: string[]) => ({
	title: templateText.default("{title}"),
	caption: templateText.default("Clipped by {clipper} on twitch.tv/{channel}"),
	hashtags: hashtagList.default(hashtags),
});
const plainTemplate = z.object(templateFields(["twitch", "clips"])).strict();

/** YouTube categories that fit clips from a stream. */
export const youtubeCategories = [
	{ id: "20", label: "Gaming" },
	{ id: "24", label: "Entertainment" },
	{ id: "22", label: "People & Blogs" },
	{ id: "23", label: "Comedy" },
	{ id: "10", label: "Music" },
	{ id: "17", label: "Sports" },
	{ id: "28", label: "Science & Technology" },
	{ id: "26", label: "Howto & Style" },
	{ id: "27", label: "Education" },
] as const;
export type YouTubeCategory = (typeof youtubeCategories)[number]["id"];
/** The parts of a YouTube upload that are not text; stored with each post. */
export const youtubeOptionsSchema = z.object({
	category: z.enum(youtubeCategories.map(({ id }) => id) as [YouTubeCategory, ...YouTubeCategory[]]).default("20"),
	notifySubscribers: z.boolean().default(false),
	madeForKids: z.boolean().default(false),
});

/** Twitch purple, the default accent of a Discord post. */
export const DEFAULT_DISCORD_COLOR = "#9146FF";
/** The parts of a Discord post that are not text; stored with each post. */
export const discordStyleSchema = z.object({
	color: z
		.string()
		.regex(/^#[0-9a-f]{6}$/i)
		.default(DEFAULT_DISCORD_COLOR),
	buttonLabel: z.string().trim().max(80).default("Watch on Twitch"),
	/** Adds a second button to the creator's Clipify page. */
	moreClips: z.boolean().default(true),
	/** Role to ping with the best clip of a stream. */
	roleId: z
		.string()
		.regex(/^\d{5,30}$/)
		.nullable()
		.default(null),
});
export type DiscordStyle = z.infer<typeof discordStyleSchema>;
/** What is stored with a post: the style, and whether the roles in its caption are notified. */
export const discordPostSchema = discordStyleSchema.extend({ pingCaption: z.boolean().default(false) });

export type DiscordRole = { id: string; name: string };
/** Splits a text at Discord's role mentions, for example `<@&123456>`. */
export function splitRoleMentions(text: string) {
	return text
		.split(/(<@&\d{5,30}>)/)
		.filter(Boolean)
		.map((part) => ({ text: part, roleId: /^<@&(\d{5,30})>$/.exec(part)?.[1] ?? null }));
}
/** Viewers write clip titles, so a mention in one must stay text. Only the creator's own template may contain one. */
const withoutMentions = (values: AutopostTextValues): AutopostTextValues => ({ ...values, title: values.title.replace(/<(?=[@#])/g, "<\u200b") });

/** How a post looks on each platform. */
export const autopostTemplatesSchema = z
	.object({
		discord: z
			.object({ ...templateFields([]), ...discordStyleSchema.shape, format: z.enum(["desktop", "mobile"]).default("desktop") })
			.strict()
			.prefault({}),
		youtube: z
			.object({ ...templateFields(["twitch", "clips"]), ...youtubeOptionsSchema.shape })
			.strict()
			.prefault({}),
		tiktok: plainTemplate.prefault({}),
		instagram: plainTemplate.prefault({}),
	})
	.strict();
export type AutopostTemplates = z.infer<typeof autopostTemplatesSchema>;
export type AutopostTemplate = z.infer<typeof plainTemplate>;

/** Only Discord shows both shapes well; the other platforms expect vertical videos. */
export function autopostVideoFormat(provider: AutopostProvider, templates: AutopostTemplates) {
	return provider === "discord" ? templates.discord.format : "mobile";
}

export const autopostSettingsSchema = z
	.object({
		maxClipsPerStream: z.number().int().min(1).max(10).default(3),
		minViews: z.number().int().min(0).max(10_000_000).default(0),
		minDuration: z.number().min(0).max(60).default(5),
		maxDuration: z.number().min(5).max(180).default(60),
		blockedWords: z.array(z.string().trim().min(1).max(50)).max(100).default([]),
		blockedClippers: z.array(z.string().trim().min(1).max(50)).max(100).default([]),
		skipMusicCategories: z.boolean().default(true),
		templates: autopostTemplatesSchema.prefault({}),
		/** Saved clip layout template; null uses the default layout. */
		layoutId: z
			.string()
			.regex(/^[a-zA-Z0-9_-]{1,200}$/)
			.nullable()
			.default(null),
	})
	.strict()
	.refine((settings) => settings.minDuration < settings.maxDuration, { message: "The shortest clip length must be below the longest.", path: ["maxDuration"] });
export type AutopostSettings = z.infer<typeof autopostSettingsSchema>;
export const defaultAutopostSettings = (): AutopostSettings => autopostSettingsSchema.parse({});

export type AutopostClip = { id: string; title: string; views: number; duration: number; createdAt: string; vodOffsetSeconds: number | null; clipperId: string; clipperName: string; gameId: string };
export type AutopostCandidate = { clip: AutopostClip; momentClipIds: string[]; clippers: string[]; score: number; parts: { views: number; clips: number; clippers: number; duration: number } };

/** Pure eligibility check; the reason is shown to the creator when a clip is skipped. */
export function autopostSkipReason(clip: AutopostClip, settings: AutopostSettings): "views" | "duration" | "blocked_word" | "blocked_clipper" | "music" | null {
	if (clip.duration < settings.minDuration || clip.duration > settings.maxDuration) return "duration";
	const title = clip.title.toLocaleLowerCase();
	if (settings.blockedWords.some((word) => title.includes(word.toLocaleLowerCase()))) return "blocked_word";
	const clipper = clip.clipperName.toLocaleLowerCase();
	if (settings.blockedClippers.some((name) => name.replace(/^@/, "").toLocaleLowerCase() === clipper)) return "blocked_clipper";
	if (settings.skipMusicCategories && (MUSIC_CATEGORY_IDS as readonly string[]).includes(clip.gameId)) return "music";
	if (clip.views < settings.minViews) return "views";
	return null;
}

function durationFit(seconds: number) {
	if (seconds >= 15 && seconds <= 60) return 1;
	if (seconds >= 10 && seconds <= 90) return 0.5;
	return 0;
}

/** Clips of one moment are usually made within seconds of each other. */
const SAME_MOMENT_MS = 45_000;
/** Twitch adds the position in the stream later, so fresh clips without one are matched by when they were made. */
function autopostMoments(clips: AutopostClip[]) {
	const placed = groupStreamMoments(clips.filter((clip) => clip.vodOffsetSeconds !== null)).map((moment) => moment.clips);
	const created = (clip: AutopostClip) => Date.parse(clip.createdAt);
	const moments = placed.map((group) => ({ from: Math.min(...group.map(created)), clips: group }));
	for (const clip of clips.filter((entry) => entry.vodOffsetSeconds === null).sort((a, b) => created(a) - created(b) || a.id.localeCompare(b.id))) {
		const near = moments.filter((moment) => Math.abs(created(clip) - moment.from) <= SAME_MOMENT_MS).sort((a, b) => Math.abs(created(clip) - a.from) - Math.abs(created(clip) - b.from))[0];
		if (near) near.clips.push(clip);
		else moments.push({ from: created(clip), clips: [clip] });
	}
	return moments.map((moment) => ({ clips: moment.clips.sort((a, b) => b.views - a.views || a.id.localeCompare(b.id)) }));
}

/** Ranks the moments of one stream. Several viewers clipping the same moment is the strongest signal. */
export function rankAutopostCandidates(clips: AutopostClip[], settings: AutopostSettings): AutopostCandidate[] {
	const candidates: AutopostCandidate[] = [];
	for (const moment of autopostMoments(clips)) {
		const eligible = moment.clips.filter((clip) => autopostSkipReason(clip, settings) === null);
		const best = eligible[0];
		if (!best) continue;
		const clippers = [...new Set(moment.clips.map((clip) => clip.clipperName).filter(Boolean))];
		const parts = { views: Math.log1p(moment.clips.reduce((sum, clip) => sum + clip.views, 0)), clips: 1.5 * (moment.clips.length - 1), clippers: clippers.length > 1 ? clippers.length - 1 : 0, duration: durationFit(best.duration) };
		const score = Math.round((parts.views + parts.clips + parts.clippers + parts.duration) * 1000) / 1000;
		candidates.push({ clip: best, momentClipIds: moment.clips.map((clip) => clip.id), clippers, score, parts });
	}
	return candidates.sort((a, b) => b.score - a.score || b.clip.views - a.clip.views || a.clip.id.localeCompare(b.clip.id)).slice(0, settings.maxClipsPerStream);
}

export type AutopostTextValues = { title: string; channel: string; clipper: string; views: number; link: string };
/** Placeholders a creator can use in a title or caption. */
export const autopostVariables: { id: keyof AutopostTextValues; label: string }[] = [
	{ id: "title", label: "Clip title" },
	{ id: "clipper", label: "Clipped by" },
	{ id: "channel", label: "Your Twitch name" },
	{ id: "views", label: "Views" },
	{ id: "link", label: "Clip link" },
];
export function fillAutopostTemplate(value: string, values: AutopostTextValues) {
	return value
		.replace(/\{(title|channel|clipper|views|link)\}/g, (_, key: keyof AutopostTextValues) => String(values[key]))
		.replace(/[ \t]+/g, " ")
		.trim();
}

/** Characters per field; a title of 0 means the platform has none. The database keeps 255 characters of a title. */
export const autopostTextLimits: Record<AutopostProvider, { title: number; caption: number }> = { discord: { title: 255, caption: 1800 }, youtube: { title: 100, caption: 4800 }, tiktok: { title: 0, caption: 2200 }, instagram: { title: 0, caption: 2200 } };
function clamp(text: string, maximum: number) {
	const chars = Array.from(text);
	return chars.length <= maximum
		? text
		: `${chars
				.slice(0, Math.max(0, maximum - 1))
				.join("")
				.trimEnd()}…`;
}

/** YouTube counts the bytes of a description, and emoji take several. */
const YOUTUBE_DESCRIPTION_BYTES = 5000;
export function clampYouTubeDescription(text: string) {
	const encoder = new TextEncoder();
	if (encoder.encode(text).length <= YOUTUBE_DESCRIPTION_BYTES) return text;
	let bytes = 3;
	let kept = "";
	for (const char of text) {
		bytes += encoder.encode(char).length;
		if (bytes > YOUTUBE_DESCRIPTION_BYTES) break;
		kept += char;
	}
	return `${kept.trimEnd()}…`;
}
/** YouTube rejects angle brackets in titles and descriptions. */
export const cleanYouTubeText = (text: string) => text.replace(/[<>]/g, "").trim();

/** Builds platform-safe text. TikTok and Instagram have no separate title, so it leads the caption. */
export function buildAutopostText(provider: AutopostProvider, template: AutopostTemplate, input: AutopostTextValues) {
	const values = provider === "discord" ? withoutMentions(input) : input;
	const hashtags = template.hashtags.map((tag) => `#${tag.replace(/^#/, "")}`);
	if (provider === "youtube" && !hashtags.some((tag) => tag.toLowerCase() === "#shorts")) hashtags.push("#Shorts");
	const clean = (text: string) => (provider === "youtube" ? cleanYouTubeText(text) : text);
	const title = clean(fillAutopostTemplate(template.title, values)) || clean(values.title) || "Clip";
	const description = clean(fillAutopostTemplate(template.caption, values));
	const limit = autopostTextLimits[provider];
	if (limit.title === 0) return { title: "", caption: clamp([title, description, hashtags.join(" ")].filter(Boolean).join("\n\n"), limit.caption) };
	const caption = clamp([description, hashtags.join(" ")].filter(Boolean).join("\n\n"), limit.caption);
	return { title: clamp(title, limit.title), caption: provider === "youtube" ? clampYouTubeDescription(caption) : caption };
}
