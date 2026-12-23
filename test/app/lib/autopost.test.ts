import { allowedAutopostModes, clampYouTubeDescription, showsClipifyMark, autopostVideoFormat, autopostSettingsSchema, autopostSkipReason, buildAutopostText, defaultAutopostSettings, fillAutopostTemplate, rankAutopostCandidates, type AutopostClip, splitRoleMentions } from "@lib/autopost";

const clip = (id: string, offset: number | null, overrides: Partial<AutopostClip> = {}): AutopostClip => ({ id, title: `Clip ${id}`, views: 10, duration: 30, createdAt: "2026-12-01T20:00:00Z", vodOffsetSeconds: offset, clipperId: `u-${id}`, clipperName: `viewer_${id}`, gameId: "509658", ...overrides });

describe("rankAutopostCandidates", () => {
	it("ranks a moment clipped by several viewers above a single clip with more views", () => {
		const result = rankAutopostCandidates([clip("solo", 500, { views: 40 }), clip("a", 100, { views: 12 }), clip("b", 105, { views: 8 }), clip("c", 102, { views: 5 })], defaultAutopostSettings());
		expect(result.map((candidate) => candidate.clip.id)).toEqual(["a", "solo"]);
		expect(result[0].momentClipIds.sort()).toEqual(["a", "b", "c"]);
		expect(result[0].clippers).toHaveLength(3);
	});

	it("posts the best eligible clip of a moment and drops moments without one", () => {
		const settings = { ...defaultAutopostSettings(), blockedWords: ["SPOILER"] };
		const result = rankAutopostCandidates([clip("top", 100, { views: 50, title: "big spoiler" }), clip("next", 102, { views: 5 }), clip("lonely", 900, { title: "Spoiler again" })], settings);
		expect(result.map((candidate) => candidate.clip.id)).toEqual(["next"]);
	});

	it("treats clips made at almost the same time as one moment when Twitch gives no position", () => {
		const at = (seconds: number) => ({ createdAt: new Date(Date.UTC(2026, 11, 1, 20, 0, seconds)).toISOString() });
		const result = rankAutopostCandidates([clip("a", null, at(0)), clip("b", null, at(20)), clip("later", null, at(600))], defaultAutopostSettings());
		expect(result.map((candidate) => candidate.momentClipIds.length).sort()).toEqual([1, 2]);
	});

	it("limits the result to the configured number of clips per stream", () => {
		const clips = Array.from({ length: 8 }, (_, index) => clip(String(index), index * 200, { views: index }));
		expect(rankAutopostCandidates(clips, { ...defaultAutopostSettings(), maxClipsPerStream: 2 }).map((candidate) => candidate.clip.id)).toEqual(["7", "6"]);
		expect(rankAutopostCandidates([], defaultAutopostSettings())).toEqual([]);
	});
});

describe("autopostSkipReason", () => {
	const settings = { ...defaultAutopostSettings(), minViews: 3, blockedClippers: ["@Spammer"] };
	it.each([
		[{ duration: 3 }, "duration"],
		[{ duration: 90 }, "duration"],
		[{ clipperName: "spammer" }, "blocked_clipper"],
		[{ gameId: "26936" }, "music"],
		[{ views: 1 }, "views"],
		[{}, null],
	])("%j is %s", (overrides, reason) => {
		expect(autopostSkipReason(clip("x", 0, overrides), settings)).toBe(reason);
	});
	it("allows music categories when the creator turns the guard off", () => {
		expect(autopostSkipReason(clip("x", 0, { gameId: "26936" }), { ...settings, skipMusicCategories: false })).toBeNull();
	});
});

describe("text", () => {
	const values = { title: "Insane <clutch>", channel: "streamer", clipper: "viewer", views: 1280, link: "https://clips.twitch.tv/Some_Clip" };
	const templates = defaultAutopostSettings().templates;
	it("fills known placeholders and leaves the rest of the text alone", () => {
		expect(fillAutopostTemplate("{title} | {views} by {clipper} {unknown}", values)).toBe("Insane <clutch> | 1280 by viewer {unknown}");
	});
	it("builds YouTube text with #Shorts and without angle brackets", () => {
		const text = buildAutopostText("youtube", templates.youtube, values);
		expect(text.title).toBe("Insane clutch");
		expect(text.caption).toContain("#Shorts");
		expect(text.caption).toContain("twitch.tv/streamer");
	});
	it("puts the title into the caption where the platform has no title and clamps long text", () => {
		const text = buildAutopostText("tiktok", { ...templates.tiktok, caption: "x".repeat(400) }, { ...values, title: "y".repeat(3000) });
		expect(text.title).toBe("");
		expect(Array.from(text.caption)).toHaveLength(2200);
		expect(text.caption.endsWith("…")).toBe(true);
	});
});

it("keeps a role from the template but not one a viewer wrote into a clip title", () => {
	const { templates } = autopostSettingsSchema.parse({ templates: { discord: { title: "{title}", caption: "{title} for <@&123456>" } } });
	const text = buildAutopostText("discord", templates.discord, { title: "<@&999999> <@1> a < b", channel: "c", clipper: "v", views: 1, link: "https://clips.twitch.tv/x" });
	expect(splitRoleMentions(text.caption).flatMap((part) => part.roleId ?? [])).toEqual(["123456"]);
	expect(text.title).not.toMatch(/<@/);
	expect(text.title).toContain("a < b");
});

it("keeps a separate template for every platform", () => {
	const { templates } = autopostSettingsSchema.parse({ templates: { discord: { title: "New clip: {title}", color: "#112233" } } });
	expect(templates.discord).toMatchObject({ title: "New clip: {title}", color: "#112233", buttonLabel: "Watch on Twitch", roleId: null, hashtags: [], format: "desktop" });
	expect(templates.youtube).toEqual({ title: "{title}", caption: "Clipped by {clipper} on twitch.tv/{channel}", hashtags: ["twitch", "clips"], category: "20", notifySubscribers: false, madeForKids: false });
});

it("lets only Discord choose the video format", () => {
	const { templates } = autopostSettingsSchema.parse({ templates: { discord: { format: "mobile" } } });
	expect(autopostVideoFormat("discord", templates)).toBe("mobile");
	expect(autopostVideoFormat("discord", autopostSettingsSchema.parse({}).templates)).toBe("desktop");
	for (const provider of ["youtube", "tiktok", "instagram"] as const) expect(autopostVideoFormat(provider, autopostSettingsSchema.parse({}).templates)).toBe("mobile");
});

it("never marks TikTok videos and lets only Pro remove the mark elsewhere", () => {
	expect(showsClipifyMark("tiktok", false)).toBe(false);
	expect(showsClipifyMark("tiktok", true, true)).toBe(false);
	expect(showsClipifyMark("youtube", false, false)).toBe(true);
	expect(showsClipifyMark("youtube", true, false)).toBe(false);
	expect(showsClipifyMark("discord", true)).toBe(true);
});

it("only lets TikTok post after approval", () => {
	expect(allowedAutopostModes("tiktok")).toEqual(["approve"]);
	expect(allowedAutopostModes("youtube")).toEqual(["automatic", "approve"]);
});

it("rejects inconsistent duration bounds and unknown settings", () => {
	expect(autopostSettingsSchema.safeParse({ minDuration: 50, maxDuration: 40 }).success).toBe(false);
	expect(autopostSettingsSchema.safeParse({ surprise: true }).success).toBe(false);
	expect(autopostSettingsSchema.safeParse({ templates: { youtube: { hashtags: ["no spaces allowed"] } } }).success).toBe(false);
	expect(autopostSettingsSchema.safeParse({ templates: { discord: { color: "red" } } }).success).toBe(false);
});

it("keeps a YouTube description within 5000 bytes without cutting a character", () => {
	const text = clampYouTubeDescription("ü".repeat(4000));
	expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(5000);
	expect(text).not.toContain("\uFFFD");
	expect(clampYouTubeDescription("short")).toBe("short");
});
