import type { Gallery, TwitchClip } from "@types";

const validateAuth = jest.fn();
const getPlaylistRuntimeClipsForOwnerServer = jest.fn();
const getCachedClipsByOwner = jest.fn();
const getCachedClipByOwner = jest.fn();
const getTwitchClipPlaybackUrl = jest.fn();
const getTwitchClipBatch = jest.fn();
const resolveUserEntitlements = jest.fn();
const getFeatureAccess = jest.fn();
const canResolvePublicClipPlayback = jest.fn();
const revalidatePath = jest.fn();
const authorizeCreatorOperation = jest.fn(async ({ creatorId }: { creatorId: string }) => {
	const actor = await validateAuth();
	if (!actor) return { allowed: false, code: "AUTHENTICATION_REQUIRED" };
	if (actor.id !== creatorId && !((selectResults.shift() as unknown[]) ?? []).length) return { allowed: false, code: "ACCESS_PATH_REQUIRED" };
	return { allowed: true, accessPath: actor.id === creatorId ? "owner" : "direct", creator: { ...actor, id: creatorId }, authUserId: actor.id, sessionId: "test", creatorOrganizationId: `org:${creatorId}` };
});
const listAuthorizedCreatorOperations = jest.fn(async () => {
	const actor = await validateAuth();
	if (!actor) return [];
	const managed = ((selectResults.shift() as Array<{ ownerId?: string; userId?: string }>) ?? []).map((row) => row.ownerId ?? row.userId).filter((id): id is string => Boolean(id));
	return [actor.id, ...managed.filter((id) => id !== actor.id)].map((id) => ({ allowed: true, accessPath: id === actor.id ? "owner" : "direct", creator: { ...actor, id }, authUserId: actor.id, sessionId: "test", creatorOrganizationId: `org:${id}` }));
});

const selectResults: unknown[] = [];
const insertedRows: unknown[][] = [];
const updatedRows: unknown[][] = [];
const dbSelect = jest.fn(() => {
	const result = selectResults.shift() ?? [];
	const chain: Record<string, jest.Mock> = {};
	for (const method of ["from", "innerJoin", "where", "orderBy", "limit"]) chain[method] = jest.fn(() => chain);
	chain.execute = jest.fn().mockResolvedValue(result);
	return chain;
});
const dbInsert = jest.fn(() => {
	const result = insertedRows.shift() ?? [];
	const chain: Record<string, jest.Mock> = {};
	for (const method of ["values", "returning"]) chain[method] = jest.fn(() => chain);
	chain.execute = jest.fn().mockResolvedValue(result);
	return chain;
});
const dbUpdate = jest.fn(() => {
	const result = updatedRows.shift() ?? [];
	const chain: Record<string, jest.Mock> = {};
	for (const method of ["set", "where", "returning"]) chain[method] = jest.fn(() => chain);
	chain.execute = jest.fn().mockResolvedValue(result);
	return chain;
});
const dbDeleteExecute = jest.fn().mockResolvedValue(undefined);
const dbDelete = jest.fn(() => {
	const chain: Record<string, jest.Mock> = {};
	chain.where = jest.fn(() => chain);
	chain.execute = dbDeleteExecute;
	return chain;
});
const dbExecute = jest.fn().mockResolvedValue(undefined);
type DbMock = { select: typeof dbSelect; insert: typeof dbInsert; update: typeof dbUpdate; delete: typeof dbDelete; execute: typeof dbExecute; transaction: jest.Mock };
const db: DbMock = { select: dbSelect, insert: dbInsert, update: dbUpdate, delete: dbDelete, execute: dbExecute, transaction: jest.fn() };
const dbTransaction = db.transaction;
dbTransaction.mockImplementation(async (callback: (tx: DbMock) => unknown) => callback(db));

jest.mock("@actions/auth", () => ({ validateAuth: (...args: unknown[]) => validateAuth(...args) }));
jest.mock("@actions/database", () => ({ getPlaylistRuntimeClipsForOwnerServer: (...args: unknown[]) => getPlaylistRuntimeClipsForOwnerServer(...args) }));
jest.mock("@actions/twitch", () => ({ getTwitchClipBatch: (...args: unknown[]) => getTwitchClipBatch(...args), getCachedClipByOwner: (...args: unknown[]) => getCachedClipByOwner(...args), getTwitchClipPlaybackUrl: (...args: unknown[]) => getTwitchClipPlaybackUrl(...args) }));
jest.mock("@/server/clip-cache-read", () => ({ readCachedClipsByOwner: (...args: unknown[]) => getCachedClipsByOwner(...args) }));
jest.mock("@/db/client", () => ({ db }));
jest.mock("@lib/entitlements", () => ({ resolveUserEntitlements: (...args: unknown[]) => resolveUserEntitlements(...args) }));
jest.mock("@lib/featureAccess", () => ({ getFeatureAccess: (...args: unknown[]) => getFeatureAccess(...args) }));
jest.mock("@actions/rateLimit", () => ({ canResolvePublicClipPlayback: (...args: unknown[]) => canResolvePublicClipPlayback(...args) }));
jest.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
jest.mock("@/auth/authorize-operation", () => ({ authorizeCreatorOperation: (input: { creatorId: string }) => authorizeCreatorOperation(input), listAuthorizedCreatorOperations: () => listAuthorizedCreatorOperations() }));
jest.mock("@/server/entitlements/resource-access", () => ({ resolveRetainedResourceAccess: jest.fn(async () => ({ read: true, delete: true, update: true, runtime: true, withinFreeAllowance: true })) }));

const gallery = (patch: Partial<Gallery> = {}): Gallery => ({
	id: "gallery-1",
	ownerId: "owner",
	configurationRevision: 1,
	name: "Highlights",
	published: true,
	source: "live",
	playlistId: null,
	layout: "grid",
	gridAuto: true,
	gridMobileColumns: 1,
	gridTabletColumns: 3,
	gridDesktopColumns: 4,
	listDensity: "comfortable",
	carouselMobileCards: 1,
	carouselTabletCards: 2,
	carouselDesktopCards: 3,
	carouselShowNavigation: true,
	carouselShowIndicators: true,
	showTitle: true,
	showCreator: true,
	showViews: true,
	showDuration: true,
	showCreatedAt: false,
	liveSort: "newest",
	liveTimeWindow: "all",
	liveCustomStart: null,
	liveCustomEnd: null,
	liveResultLimit: 12,
	includeCategories: [],
	excludeCategories: [],
	minimumViews: 0,
	minimumDuration: 0,
	maximumDuration: 0,
	titleBlacklist: [],
	creatorAllowlist: [],
	creatorBlocklist: [],
	theme: "system",
	accentColor: "#7C3AED",
	backgroundMode: "transparent",
	backgroundColor: "#000000",
	cardSurfaceColor: "#18181B",
	textColor: "#FFFFFF",
	cardRadius: 16,
	gap: 16,
	thumbnailTreatment: "cover",
	modalBackdrop: "rgba(0,0,0,0.72)",
	desktopModalWidth: 960,
	createdAt: new Date("2026-01-01T00:00:00Z"),
	updatedAt: new Date("2026-01-01T00:00:00Z"),
	...patch,
});

const clip = (id: string): TwitchClip => ({ id, url: `https://clips.twitch.tv/${id}`, embed_url: "", broadcaster_id: "owner", broadcaster_name: "Owner", creator_id: "creator", creator_name: "Creator", video_id: "", game_id: "game", language: "en", title: `Clip ${id}`, view_count: 10, created_at: "2026-08-01T00:00:00Z", thumbnail_url: `${id}.jpg`, duration: 20 });

const queueSelect = (...results: unknown[]) => selectResults.push(...results);
const loadActions = async () => import("@actions/gallery");

describe("gallery actions", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		for (const mock of [validateAuth, getPlaylistRuntimeClipsForOwnerServer, getCachedClipsByOwner, getCachedClipByOwner, getTwitchClipPlaybackUrl, resolveUserEntitlements, getFeatureAccess, canResolvePublicClipPlayback, revalidatePath]) mock.mockReset();
		selectResults.length = 0;
		insertedRows.length = 0;
		updatedRows.length = 0;
		validateAuth.mockResolvedValue({ id: "owner", plan: "free" });
		resolveUserEntitlements.mockResolvedValue({ effectivePlan: "free" });
		getFeatureAccess.mockReturnValue({ allowed: false });
		canResolvePublicClipPlayback.mockResolvedValue(true);
		getCachedClipsByOwner.mockResolvedValue([clip("a"), clip("b")]);
		getCachedClipByOwner.mockResolvedValue(null);
		getPlaylistRuntimeClipsForOwnerServer.mockResolvedValue([clip("playlist")]);
		getTwitchClipPlaybackUrl.mockResolvedValue("https://video.example/clip.mp4");
	});

	it("returns no galleries for an unauthenticated or mismatched account", async () => {
		const { getAllGalleries } = await loadActions();
		validateAuth.mockResolvedValueOnce(null);
		await expect(getAllGalleries("owner")).resolves.toBeNull();
		validateAuth.mockResolvedValueOnce({ id: "other" });
		await expect(getAllGalleries("owner")).resolves.toBeNull();
		expect(dbSelect).not.toHaveBeenCalled();
	});

	it("loads galleries for the owner and deduplicated managed creators", async () => {
		const { getAllGalleries } = await loadActions();
		const rows = [gallery(), gallery({ id: "gallery-2", ownerId: "managed" })];
		queueSelect([{ ownerId: "managed" }, { ownerId: "managed" }, { ownerId: "owner" }], rows);
		await expect(getAllGalleries("owner")).resolves.toEqual(rows);
		expect(dbSelect).toHaveBeenCalledTimes(1);
	});

	it("requires owner or editor access and resolves owner entitlements", async () => {
		const { getGallery } = await loadActions();
		validateAuth.mockResolvedValueOnce(null);
		await expect(getGallery("gallery-1")).resolves.toBeNull();

		validateAuth.mockResolvedValue({ id: "intruder", plan: "free" });
		queueSelect([gallery()], []);
		await expect(getGallery("gallery-1")).resolves.toBeNull();

		validateAuth.mockResolvedValue({ id: "editor", plan: "free" });
		authorizeCreatorOperation.mockResolvedValueOnce({ allowed: true, accessPath: "direct", creator: { id: "owner", plan: "pro" }, authUserId: "editor", sessionId: "test", creatorOrganizationId: "org:owner" });
		selectResults.length = 0;
		queueSelect([gallery()], [{ plan: "pro" }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		await expect(getGallery("gallery-1")).resolves.toEqual(gallery());
		expect(resolveUserEntitlements).toHaveBeenCalledWith({ id: "owner", plan: "pro" });
	});

	it("keeps managed gallery access Free when the owner record disappears", async () => {
		const { getGallery } = await loadActions();
		validateAuth.mockResolvedValue({ id: "editor", plan: "free" });
		queueSelect([gallery()], [{ userId: "owner" }], []);
		await expect(getGallery("gallery-1")).resolves.toEqual(gallery());
		expect(resolveUserEntitlements).not.toHaveBeenCalled();
	});

	it("builds owner previews for live Free galleries with downgrade and attribution", async () => {
		const { getGalleryPreview } = await loadActions();
		queueSelect([gallery({ liveResultLimit: 99, liveSort: "stable_random", accentColor: "#123456" })], [{ plan: "free" }], [{ username: "Alice" }]);
		const result = await getGalleryPreview("gallery-1");
		expect(result).toMatchObject({ ownerName: "Alice", showAttribution: true, canUseAdvanced: false });
		expect(result?.gallery).toMatchObject({ liveResultLimit: 50, liveSort: "newest", accentColor: "#7C3AED" });
		expect(result?.clips.map((item) => item.id)).toEqual(["a", "b"]);
		expect(getCachedClipsByOwner).toHaveBeenCalledWith("owner");
	});

	it("builds Pro curated previews and falls back to a creator label", async () => {
		const { getGalleryPreview } = await loadActions();
		const curated = gallery({ source: "curated", playlistId: "playlist", accentColor: "#123456" });
		queueSelect([curated], []);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		const result = await getGalleryPreview("gallery-1");
		expect(result).toMatchObject({ ownerName: "Clipify creator", showAttribution: false, canUseAdvanced: true, gallery: curated });
		expect(getPlaylistRuntimeClipsForOwnerServer).toHaveBeenCalledWith("owner", "playlist");
	});

	it("returns null for inaccessible previews and clips outside the resolved sequence", async () => {
		const { getGalleryPreview, getGalleryPreviewPlayer } = await loadActions();
		validateAuth.mockResolvedValue(null);
		await expect(getGalleryPreview("gallery-1")).resolves.toBeNull();
		await expect(getGalleryPreviewPlayer("gallery-1", "missing")).resolves.toBeNull();
	});

	it("loads preview playback and tolerates playback resolution failures", async () => {
		const { getGalleryPreviewPlayer } = await loadActions();
		queueSelect([gallery()], [{ username: "Alice" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryPreviewPlayer("gallery-1", "a")).resolves.toMatchObject({ selectedIndex: 0, playbackUrl: "https://video.example/clip.mp4" });

		queueSelect([gallery()], [{ username: "Alice" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		getTwitchClipPlaybackUrl.mockRejectedValueOnce(new Error("Twitch failed"));
		await expect(getGalleryPreviewPlayer("gallery-1", "a")).resolves.toMatchObject({ playbackUrl: null });
	});

	it("plays a clip selected from an unsaved draft preview", async () => {
		const { getGalleryPreviewPlayer } = await loadActions();
		queueSelect([gallery({ source: "curated", playlistId: null })], [{ username: "Alice" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		getCachedClipByOwner.mockResolvedValueOnce(clip("draft"));
		await expect(getGalleryPreviewPlayer("gallery-1", "draft")).resolves.toMatchObject({ selectedIndex: 0, clips: [{ id: "draft" }], playbackUrl: "https://video.example/clip.mp4" });
		expect(getCachedClipByOwner).toHaveBeenCalledWith("owner", "draft");
	});

	it("resolves unsaved live and curated preview sources without persisting them", async () => {
		const { getGalleryDraftPreview } = await loadActions();
		queueSelect([gallery({ source: "curated", playlistId: "playlist" })]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryDraftPreview("gallery-1", { source: "live", liveSort: "most_viewed", liveResultLimit: 1 })).resolves.toMatchObject({ clips: [{ id: "a" }] });

		queueSelect([gallery({ source: "live" })]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryDraftPreview("gallery-1", { source: "curated", playlistId: null })).resolves.toEqual({ clips: [] });

		queueSelect([gallery({ source: "live" })], [{ id: "playlist" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryDraftPreview("gallery-1", { source: "curated", playlistId: "playlist" })).resolves.toMatchObject({ clips: [{ id: "playlist" }] });
		expect(getPlaylistRuntimeClipsForOwnerServer).toHaveBeenLastCalledWith("owner", "playlist");
	});

	it("rejects an inaccessible draft playlist and a missing draft clip", async () => {
		const { getGalleryDraftPreview, getGalleryPreviewPlayer } = await loadActions();
		queueSelect([gallery({ source: "live" })], []);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryDraftPreview("gallery-1", { source: "curated", playlistId: "foreign" })).resolves.toBeNull();

		queueSelect([gallery({ source: "curated", playlistId: null })], [{ username: "Alice" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(getGalleryPreviewPlayer("gallery-1", "missing")).resolves.toBeNull();
	});

	it("rejects unauthorized gallery creation", async () => {
		const { createGallery } = await loadActions();
		validateAuth.mockResolvedValueOnce(null);
		await expect(createGallery("owner")).resolves.toBeNull();
		validateAuth.mockResolvedValue({ id: "intruder", plan: "free" });
		queueSelect([]);
		await expect(createGallery("owner")).resolves.toBeNull();
		expect(dbTransaction).not.toHaveBeenCalled();
	});

	it("enforces the Free creation limit and creates a normalized default gallery", async () => {
		const { createGallery } = await loadActions();
		authorizeCreatorOperation.mockResolvedValueOnce({ allowed: true, accessPath: "owner", creator: { id: "owner", plan: "free" }, authUserId: "owner", sessionId: "test", creatorOrganizationId: "org:owner" });
		queueSelect([{ plan: "free" }], [{ id: "existing" }]);
		await expect(createGallery("owner")).rejects.toThrow("Free plan allows one gallery");

		authorizeCreatorOperation.mockResolvedValueOnce({ allowed: true, accessPath: "owner", creator: { id: "owner", plan: "free" }, authUserId: "owner", sessionId: "test", creatorOrganizationId: "org:owner" });
		queueSelect([{ plan: "free" }], []);
		insertedRows.push([gallery({ name: "My clip gallery" })]);
		await expect(createGallery("owner", "   ")).resolves.toMatchObject({ name: "My clip gallery" });
		expect(dbInsert).toHaveBeenCalled();
		expect(dbExecute).toHaveBeenCalledTimes(2);
	});

	it("lets direct and managed Pro owners create multiple galleries", async () => {
		const { createGallery } = await loadActions();
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		insertedRows.push([gallery({ name: "Direct Pro" })]);
		await expect(createGallery("owner", " Direct Pro ")).resolves.toMatchObject({ name: "Direct Pro" });

		validateAuth.mockResolvedValue({ id: "editor", plan: "free" });
		queueSelect([{ userId: "owner" }], [{ plan: "partner" }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		insertedRows.push([gallery({ name: "Managed" })]);
		await expect(createGallery("owner", "Managed")).resolves.toMatchObject({ name: "Managed" });
	});

	it("returns null when an insert does not return a row", async () => {
		const { createGallery } = await loadActions();
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		insertedRows.push([]);
		await expect(createGallery("owner")).resolves.toBeNull();
	});

	it("validates curated playlist ownership and publication requirements", async () => {
		const { saveGallery } = await loadActions();
		queueSelect([gallery()], []);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(saveGallery("gallery-1", { source: "curated", playlistId: "foreign", published: true })).rejects.toThrow("selected playlist must belong");

		queueSelect([gallery()]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		await expect(saveGallery("gallery-1", { source: "curated", playlistId: null, published: true })).rejects.toThrow("Choose a playlist");
	});

	it("saves authorized live and curated galleries and revalidates both surfaces", async () => {
		const { saveGallery } = await loadActions();
		const saved = gallery({ name: "Saved" });
		queueSelect([gallery()]);
		updatedRows.push([saved]);
		await expect(saveGallery("gallery-1", { name: " Saved ", source: "live", liveResultLimit: 100 })).resolves.toEqual(saved);
		expect(revalidatePath).toHaveBeenCalledWith("/dashboard/galleries/gallery-1");
		expect(revalidatePath).toHaveBeenCalledWith("/gallery/gallery-1");

		queueSelect([gallery()], [{ id: "playlist" }]);
		getFeatureAccess.mockReturnValueOnce({ allowed: true });
		updatedRows.push([]);
		await expect(saveGallery("gallery-1", { source: "curated", playlistId: "playlist", published: true })).resolves.toBeNull();
	});

	it("authorizes an explicit publication-state change", async () => {
		const { saveGallery } = await loadActions();
		const unpublished = gallery({ published: false });
		queueSelect([gallery()]);
		updatedRows.push([unpublished]);
		await expect(saveGallery("gallery-1", { published: false })).resolves.toEqual(unpublished);
	});

	it("returns null when saving without access", async () => {
		const { saveGallery } = await loadActions();
		validateAuth.mockResolvedValue(null);
		await expect(saveGallery("gallery-1", { name: "Nope" })).resolves.toBeNull();
		expect(dbUpdate).not.toHaveBeenCalled();
	});

	it("deletes only accessible galleries and revalidates the dashboard", async () => {
		const { deleteGallery } = await loadActions();
		validateAuth.mockResolvedValue(null);
		await expect(deleteGallery("gallery-1")).resolves.toBe(false);

		validateAuth.mockResolvedValue({ id: "owner", plan: "free" });
		queueSelect([gallery()]);
		await expect(deleteGallery("gallery-1")).resolves.toBe(true);
		expect(dbDeleteExecute).toHaveBeenCalled();
		expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
	});

	const PUBLIC_GALLERY_ID = "3f2b8c1e-4a5d-4e6f-8a7b-9c0d1e2f3a4b";

	it("returns null for malformed public gallery ids without querying the database", async () => {
		const { getPublicGallery, getPublicGalleryPlayer } = await loadActions();
		await expect(getPublicGallery("gallery-one")).resolves.toBeNull();
		await expect(getPublicGalleryPlayer("gallery-one", "clip-one")).resolves.toBeNull();
		expect(resolveUserEntitlements).not.toHaveBeenCalled();
	});

	it.each([
		[[], null],
		[[{ gallery: gallery({ published: false }), owner: { id: "owner", username: "Alice", avatar: null, disabled: false, plan: "free" } }], null],
		[[{ gallery: gallery(), owner: { id: "owner", username: "Alice", avatar: null, disabled: true, plan: "free" } }], null],
	])("rejects unavailable public galleries", async (rows, expected) => {
		const { getPublicGallery } = await loadActions();
		queueSelect(rows);
		await expect(getPublicGallery(PUBLIC_GALLERY_ID)).resolves.toBe(expected);
	});

	it("serves public Free and Pro gallery bundles with correct attribution", async () => {
		const { getPublicGallery } = await loadActions();
		const owner = { id: "owner", username: "Alice", avatar: null, disabled: false, plan: "free" };
		queueSelect([{ gallery: gallery({ liveResultLimit: 99 }), owner }]);
		await expect(getPublicGallery(PUBLIC_GALLERY_ID)).resolves.toMatchObject({ showAttribution: true, gallery: { liveResultLimit: 50 } });

		queueSelect([{ gallery: gallery({ source: "curated", playlistId: "playlist" }), owner: { ...owner, plan: "partner" } }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		await expect(getPublicGallery(PUBLIC_GALLERY_ID)).resolves.toMatchObject({ showAttribution: false, clips: [{ id: "playlist" }] });
	});

	it("returns only public member clips and handles playback URL failures", async () => {
		const { getPublicGalleryPlayer } = await loadActions();
		const owner = { id: "owner", username: "Alice", avatar: null, disabled: false, plan: "pro" };
		queueSelect([{ gallery: gallery(), owner }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		await expect(getPublicGalleryPlayer(PUBLIC_GALLERY_ID, "missing")).resolves.toBeNull();

		queueSelect([{ gallery: gallery(), owner }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		getTwitchClipPlaybackUrl.mockResolvedValueOnce(null);
		await expect(getPublicGalleryPlayer(PUBLIC_GALLERY_ID, "b")).resolves.toMatchObject({ selectedIndex: 1, playbackUrl: null });

		queueSelect([{ gallery: gallery(), owner }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		getTwitchClipPlaybackUrl.mockRejectedValueOnce(new Error("failed"));
		await expect(getPublicGalleryPlayer(PUBLIC_GALLERY_ID, "a")).resolves.toMatchObject({ playbackUrl: null });
	});

	it("returns null when the public gallery bundle is unavailable", async () => {
		const { getPublicGalleryPlayer } = await loadActions();
		queueSelect([]);
		await expect(getPublicGalleryPlayer(PUBLIC_GALLERY_ID, "a")).resolves.toBeNull();
	});

	it("resolves published gallery playback through the shared budgeted resolver", async () => {
		const { getPublicGalleryPlayer } = await loadActions();
		const owner = { id: "owner", username: "Alice", avatar: null, disabled: false, plan: "pro" };
		queueSelect([{ gallery: gallery(), owner }]);
		resolveUserEntitlements.mockResolvedValueOnce({ effectivePlan: "pro" });
		getTwitchClipPlaybackUrl.mockResolvedValueOnce("https://video.example/clip.mp4");

		await expect(getPublicGalleryPlayer(PUBLIC_GALLERY_ID, "a")).resolves.toMatchObject({ playbackUrl: "https://video.example/clip.mp4" });
		expect(getTwitchClipPlaybackUrl).toHaveBeenCalledWith("a", "owner", { kind: "gallery", galleryId: PUBLIC_GALLERY_ID });
	});
});

describe("public demo gallery", () => {
	const original = process.env.DEMO_OVERLAY_ID;
	afterEach(() => {
		if (original === undefined) delete process.env.DEMO_OVERLAY_ID;
		else process.env.DEMO_OVERLAY_ID = original;
	});
	it("uses only the configured public demo and never requires login", async () => {
		const { getDemoGalleryClips } = await import("@actions/gallery");
		delete process.env.DEMO_OVERLAY_ID;
		expect(await getDemoGalleryClips()).toBeNull();
		process.env.DEMO_OVERLAY_ID = "demo";
		getTwitchClipBatch.mockResolvedValueOnce([]);
		expect(await getDemoGalleryClips()).toBeNull();
		getTwitchClipBatch.mockResolvedValueOnce([{ id: "clip" }]);
		expect(await getDemoGalleryClips()).toEqual({ overlayId: "demo", clips: [{ id: "clip" }] });
		expect(getTwitchClipBatch).toHaveBeenLastCalledWith("demo", undefined, undefined, [], 12);
	});
});
