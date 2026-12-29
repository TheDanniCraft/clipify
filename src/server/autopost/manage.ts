import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { db, type DatabaseClient, type QueryClient, type TransactionClient } from "@/db/client";
import { autopostAutomationsTable as automations, autopostConnectionsTable as connections, autopostDestinationsTable as destinations, autopostPostsTable as posts, autopostRunsTable as runs, runnerProviderConnectionsTable as runnerConnections, settingsTable, usersTable } from "@/db/schema";
import { listTrustedCreatorPermissions, type TrustedCreatorPrincipal } from "@/auth/authorize-operation";
import { authorizeLockedMutation } from "@/server/resources/mutation";
import { resolveUserEntitlements } from "@lib/entitlements";
import { allowedAutopostModes, autopostModes, autopostTextLimits, autopostVideoFormat, cleanYouTubeText, clampYouTubeDescription, autopostProviderSchema, autopostSettingsSchema, defaultAutopostSettings, type AutopostProvider } from "@lib/autopost";
import { deleteUnusedPostingAccounts, revokePostingAccounts } from "./accounts";
import { parseAutopostSettings, planDestinations, readStoredClip } from "./runs";
import { autopostProvidersFor } from "@/auth/autopost-access";
import { discordUserInstallUrl, listDiscordChannels, listDiscordRoles } from "./discord";
import { readTikTokCreatorInfo, tiktokPostOptionsSchema } from "./publishers";
import { AutopostError, renderAutopostClip } from "./render";

const ownerId = z.string().regex(/^[A-Za-z0-9_-]{1,255}$/);
const fail = <C extends string>(code: C, error: string) => ({ success: false as const, code, error });

async function proAccess(creatorId: string, client: QueryClient) {
	const [creator] = await client.select({ id: usersTable.id, plan: usersTable.plan }).from(usersTable).where(eq(usersTable.id, creatorId)).limit(1);
	return creator ? (await resolveUserEntitlements(creator, client)).proAccess : false;
}

async function ensureAutomation(tx: TransactionClient, creatorId: string) {
	await tx.insert(automations).values({ creatorId, settings: defaultAutopostSettings() }).onConflictDoNothing();
	const [row] = await tx.select().from(automations).where(eq(automations.creatorId, creatorId)).limit(1).for("update");
	return row;
}

export async function readAutopostOverview(principal: TrustedCreatorPrincipal, rawOwnerId: unknown, client: DatabaseClient = db) {
	const parsed = ownerId.safeParse(rawOwnerId);
	if (!parsed.success) return fail("INVALID_INPUT", "Choose an account.");
	const creatorId = parsed.data;
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, creatorId, "creator:read", tx);
		const [automation] = await tx.select().from(automations).where(eq(automations.creatorId, creatorId)).limit(1);
		const finished = ["posted", "dismissed"];
		const [destinationRows, connectionRows, youtubeRows, openRows, finishedRows, runRows, pro, [page], permissions, available] = await Promise.all([
			automation ? tx.select().from(destinations).where(eq(destinations.automationId, automation.id)) : Promise.resolve([]),
			tx.select({ id: connections.id, provider: connections.provider, name: connections.name, externalId: connections.externalId }).from(connections).where(eq(connections.ownerId, creatorId)),
			tx
				.select({ id: runnerConnections.id, name: runnerConnections.channelName })
				.from(runnerConnections)
				.where(and(eq(runnerConnections.ownerId, creatorId), eq(runnerConnections.provider, "youtube"))),
			// Read apart, so a post that still needs someone never drops out of the list behind finished ones.
			tx
				.select()
				.from(posts)
				.where(and(eq(posts.creatorId, creatorId), notInArray(posts.status, finished)))
				.orderBy(desc(posts.createdAt), posts.rank)
				.limit(100),
			tx
				.select()
				.from(posts)
				.where(and(eq(posts.creatorId, creatorId), inArray(posts.status, finished)))
				.orderBy(desc(posts.createdAt), posts.rank)
				.limit(60),
			tx.select({ id: runs.id, streamStartedAt: runs.streamStartedAt, streamEndedAt: runs.streamEndedAt, status: runs.status, dueAt: runs.dueAt, candidateCount: runs.candidateCount }).from(runs).where(eq(runs.creatorId, creatorId)).orderBy(desc(runs.streamEndedAt)).limit(10),
			proAccess(creatorId, tx),
			tx.select({ enabled: settingsTable.creatorPageEnabled }).from(settingsTable).where(eq(settingsTable.id, creatorId)).limit(1),
			listTrustedCreatorPermissions({ principal, creatorId, permissions: ["creator:update"], client: tx }),
			autopostProvidersFor(principal.authUserId, tx),
		]);
		authority.assertAuthorityCurrent();
		const providerById = new Map(destinationRows.map((row) => [row.id, row.provider as AutopostProvider]));
		const settings = parseAutopostSettings(automation?.settings);
		const enabledRows = destinationRows.filter((row) => row.enabled);
		const posting = new Set(planDestinations(enabledRows, pro, settings).destinations.map((row) => row.id));
		const active = new Set(automation?.enabled ? enabledRows.map((row) => row.id) : []);
		return {
			success: true as const,
			canEdit: permissions.has("creator:update"),
			proAccess: pro,
			automation: { enabled: automation?.enabled ?? false, revision: automation?.revision ?? 0, settings },
			destinations: destinationRows.map(({ id, provider, mode, enabled, connectionId, runnerConnectionId, target, targetName, privacy, createdAt }) => ({ id, provider: provider as AutopostProvider, mode, enabled, connectionId, runnerConnectionId, target, targetName, privacy, needsPro: enabled && !posting.has(id), createdAt: createdAt.toISOString() })),
			connections: [...connectionRows.map((row) => ({ id: row.id, provider: row.provider as AutopostProvider, name: row.name })), ...youtubeRows.map((row) => ({ id: row.id, provider: "youtube" as const, name: row.name }))],
			available,
			creatorPageEnabled: page?.enabled !== false,
			discordUserInstallUrl: discordUserInstallUrl(),
			runs: runRows.map((run) => ({ ...run, streamStartedAt: run.streamStartedAt.toISOString(), streamEndedAt: run.streamEndedAt.toISOString(), dueAt: run.dueAt.toISOString() })),
			posts: [...openRows, ...finishedRows].map((post) => ({
				id: post.id,
				runId: post.runId,
				provider: providerById.get(post.destinationId) ?? null,
				clipId: post.clipId,
				clipTitle: post.clipTitle,
				clipThumbnailUrl: post.clipThumbnailUrl,
				clippers: post.clippers,
				rank: post.rank,
				title: post.title,
				caption: post.caption,
				status: post.status,
				onHold: post.status === "queued" && !active.has(post.destinationId),
				scheduledAt: post.scheduledAt.toISOString(),
				externalUrl: post.externalUrl,
				lastError: post.lastError,
				postedAt: post.postedAt?.toISOString() ?? null,
				createdAt: post.createdAt.toISOString(),
			})),
		};
	});
}

const settingsInput = z.object({ ownerId, enabled: z.boolean(), settings: z.unknown(), expectedRevision: z.number().int().min(0) }).strict();
export async function saveAutopostSettings(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = settingsInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Check the automation settings.");
	const settings = autopostSettingsSchema.safeParse(input.data.settings);
	if (!settings.success) return fail("INVALID_INPUT", settings.error.issues[0]?.message ?? "Check the automation settings.");
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const automation = await ensureAutomation(tx, input.data.ownerId);
		if (input.data.expectedRevision !== 0 && automation.revision !== input.data.expectedRevision) return fail("CONFLICT", "These settings changed in another window. Reload to see the latest version.");
		const pro = await proAccess(input.data.ownerId, tx);
		// Free posts one clip per stream; keep a larger saved value from showing up as active.
		const values = { ...settings.data, maxClipsPerStream: pro ? settings.data.maxClipsPerStream : Math.min(settings.data.maxClipsPerStream, defaultAutopostSettings().maxClipsPerStream) };
		const [saved] = await tx
			.update(automations)
			.set({ enabled: input.data.enabled, settings: values, revision: automation.revision + 1, updatedAt: new Date() })
			.where(eq(automations.id, automation.id))
			.returning({ revision: automations.revision });
		authority.assertAuthorityCurrent();
		return { success: true as const, revision: saved.revision };
	});
}

const destinationInput = z
	.object({
		ownerId,
		provider: autopostProviderSchema,
		mode: z.enum(autopostModes),
		enabled: z.boolean().default(true),
		connectionId: z.string().uuid(),
		target: z
			.string()
			.regex(/^\d{5,30}$/)
			.nullable()
			.default(null),
		privacy: z.enum(["public", "unlisted", "private"]).default("private"),
	})
	.strict();
export async function saveAutopostDestination(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = destinationInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Check the destination settings.");
	const { provider, mode } = input.data;
	if (!(await autopostProvidersFor(principal.authUserId, client))[provider]) return fail("INVALID_INPUT", "This platform is not available yet.");
	if (!allowedAutopostModes(provider).includes(mode)) return fail("INVALID_INPUT", "TikTok posts always wait for your approval.");
	if (provider === "discord" && !input.data.target) return fail("INVALID_INPUT", "Choose the Discord channel to post in.");
	let targetName: string | null = null;
	if (provider === "discord") {
		// Discord is asked before anything is locked, so a slow answer blocks nobody.
		const [server] = await client.transaction(async (tx) => {
			const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
			const rows = await tx
				.select({ id: connections.externalId })
				.from(connections)
				.where(and(eq(connections.id, input.data.connectionId), eq(connections.ownerId, input.data.ownerId), eq(connections.provider, "discord")))
				.limit(1);
			authority.assertAuthorityCurrent();
			return rows;
		});
		if (!server) return fail("INVALID_INPUT", "Connect the account first.");
		const channels = await listDiscordChannels(server.id);
		const channel = channels?.find((entry) => entry.id === input.data.target);
		targetName = channel ? `#${channel.name}`.slice(0, 120) : null;
		// Pausing must work even when Discord is down or the channel is gone.
		if (input.data.enabled) {
			if (!channels) return fail("PROVIDER_UNAVAILABLE", "Clipify cannot read this server. Add the bot again or check its permissions.");
			if (!channel) return fail("INVALID_INPUT", "Clipify cannot see that channel. Check the bot's channel permissions.");
			if (!channel.postable) return fail("INVALID_INPUT", `Clipify may not post in #${channel.name}. Allow it to view the channel, send messages, embed links and attach files there.`);
		}
	}
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const automation = await ensureAutomation(tx, input.data.ownerId);
		if (provider === "youtube") {
			const [connection] = await tx
				.select({ id: runnerConnections.id })
				.from(runnerConnections)
				.where(and(eq(runnerConnections.id, input.data.connectionId), eq(runnerConnections.ownerId, input.data.ownerId), eq(runnerConnections.provider, "youtube")))
				.limit(1);
			if (!connection) return fail("INVALID_INPUT", "Connect a YouTube channel first.");
		} else {
			const [connection] = await tx
				.select()
				.from(connections)
				.where(and(eq(connections.id, input.data.connectionId), eq(connections.ownerId, input.data.ownerId), eq(connections.provider, provider)))
				.limit(1);
			if (!connection) return fail("INVALID_INPUT", "Connect the account first.");
		}
		const others = await tx
			.select({ id: destinations.id })
			.from(destinations)
			.where(and(eq(destinations.automationId, automation.id), ne(destinations.provider, provider), eq(destinations.enabled, true)));
		if (input.data.enabled && others.length && !(await proAccess(input.data.ownerId, tx))) return fail("PRO_REQUIRED", "Posting to more than one platform is part of Pro.");
		const values = { automationId: automation.id, provider, mode, enabled: input.data.enabled, connectionId: provider === "youtube" ? null : input.data.connectionId, runnerConnectionId: provider === "youtube" ? input.data.connectionId : null, target: provider === "discord" ? input.data.target : null, targetName, privacy: provider === "youtube" ? input.data.privacy : "public", updatedAt: new Date() };
		const [saved] = await tx
			.insert(destinations)
			.values(values)
			.onConflictDoUpdate({ target: [destinations.automationId, destinations.provider], set: { ...values, ...(provider === "discord" && !targetName ? { targetName: sql`${destinations.targetName}` } : {}) } })
			.returning({ id: destinations.id });
		authority.assertAuthorityCurrent();
		return { success: true as const, id: saved.id };
	});
}

const idInput = z.object({ ownerId, id: z.string().uuid() }).strict();
export async function removeAutopostDestination(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = idInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose a destination.");
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const [automation] = await tx.select({ id: automations.id }).from(automations).where(eq(automations.creatorId, input.data.ownerId)).limit(1);
		if (automation) await tx.delete(destinations).where(and(eq(destinations.id, input.data.id), eq(destinations.automationId, automation.id)));
		authority.assertAuthorityCurrent();
		return { success: true as const };
	});
}

export async function disconnectAutopostConnection(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = idInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose an account.");
	const unlinked = await client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		// Destinations using the account cascade with it; the Discord bot stays until removed in Discord.
		const [removed] = await tx
			.delete(connections)
			.where(and(eq(connections.id, input.data.id), eq(connections.ownerId, input.data.ownerId)))
			.returning({ authAccountId: connections.authAccountId });
		// The linked account goes with its last connection, so no tokens stay behind and it can be connected elsewhere.
		const accounts = await deleteUnusedPostingAccounts(tx, removed?.authAccountId ? [removed.authAccountId] : []);
		authority.assertAuthorityCurrent();
		return accounts;
	});
	await revokePostingAccounts(unlinked);
	return { success: true as const };
}

export async function listAutopostDiscordChannels(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = idInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose a Discord server.");
	const connection = await client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:read", tx);
		const [row] = await tx
			.select({ externalId: connections.externalId })
			.from(connections)
			.where(and(eq(connections.id, input.data.id), eq(connections.ownerId, input.data.ownerId), eq(connections.provider, "discord")))
			.limit(1);
		authority.assertAuthorityCurrent();
		return row;
	});
	if (!connection) return fail("INVALID_INPUT", "Connect a Discord server first.");
	const [channels, roles] = await Promise.all([listDiscordChannels(connection.externalId), listDiscordRoles(connection.externalId)]);
	return channels ? { success: true as const, channels, roles } : fail("PROVIDER_UNAVAILABLE", "Clipify cannot read this server. Add the bot again or check its permissions.");
}

async function ownedPost(tx: TransactionClient, creatorId: string, postId: string) {
	const [row] = await tx
		.select({ post: posts, provider: destinations.provider, connectionId: destinations.connectionId, active: sql<boolean>`${destinations.enabled} AND ${automations.enabled}` })
		.from(posts)
		.innerJoin(destinations, eq(destinations.id, posts.destinationId))
		.innerJoin(automations, eq(automations.id, destinations.automationId))
		.where(and(eq(posts.id, postId), eq(posts.creatorId, creatorId)))
		.limit(1)
		.for("update", { of: posts });
	return row;
}

export async function readTikTokApprovalInfo(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = idInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose a post.");
	const row = await client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:read", tx);
		const found = await ownedPost(tx, input.data.ownerId, input.data.id);
		authority.assertAuthorityCurrent();
		return found;
	});
	if (!row || row.provider !== "tiktok" || !row.connectionId) return fail("INVALID_INPUT", "This post is not a TikTok post.");
	try {
		const [info, clip] = await Promise.all([readTikTokCreatorInfo(input.data.ownerId, row.connectionId, AbortSignal.timeout(15000)), readStoredClip(input.data.ownerId, row.post.clipId)]);
		return { success: true as const, info: { nickname: info.creator_nickname, avatarUrl: info.creator_avatar_url ?? null, privacyLevels: info.privacy_level_options, commentDisabled: info.comment_disabled, duetDisabled: info.duet_disabled, stitchDisabled: info.stitch_disabled, maxDurationSeconds: info.max_video_post_duration_sec, clipDurationSeconds: clip?.duration ?? null } };
	} catch (error) {
		const code = error instanceof AutopostError ? error.code : "tiktok_unavailable";
		return fail("PROVIDER_UNAVAILABLE", code === "tiktok_post_limit" ? "TikTok is not accepting more posts from this account right now. Try again later." : code.endsWith("reconnect_required") ? "Reconnect your TikTok account to post." : "TikTok is not reachable right now. Try again in a moment.");
	}
}

const approveInput = z
	.object({
		ownerId,
		id: z.string().uuid(),
		title: z.string().trim().max(255).optional(),
		caption: z.string().trim().max(5000),
		tiktok: tiktokPostOptionsSchema.extend({ consent: z.literal(true) }).optional(),
	})
	.strict();
/** Approval queues the post; TikTok also needs the options and consent the creator chose for this post. */
export async function approveAutopostPost(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = approveInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Check the post before approving it.");
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const row = await ownedPost(tx, input.data.ownerId, input.data.id);
		if (!row || row.post.status !== "awaiting_approval") return fail("CONFLICT", "This post was already handled.");
		if (!row.active) return fail("CONFLICT", "Posting is turned off here. Turn it on first, then approve the post.");
		const provider = row.provider as AutopostProvider;
		const limit = autopostTextLimits[provider];
		const caption = provider === "youtube" ? cleanYouTubeText(input.data.caption) : input.data.caption;
		if (Array.from(caption).length > limit.caption || (provider === "youtube" && clampYouTubeDescription(caption) !== caption)) return fail("INVALID_INPUT", "The caption is too long for this platform. Shorten it and try again.");
		const clean = (text: string) => (provider === "youtube" ? cleanYouTubeText(text) : text.trim());
		const title = limit.title ? clean(input.data.title ?? row.post.title) || clean(row.post.title) || clean(row.post.clipTitle) || "Clip" : "";
		if (limit.title && Array.from(title).length > limit.title) return fail("INVALID_INPUT", `The title can have up to ${limit.title} characters.`);
		if (row.provider === "tiktok" && !input.data.tiktok) return fail("INVALID_INPUT", "Choose who can see the TikTok and confirm the posting terms.");
		const tiktokOptions = input.data.tiktok ? (({ consent, ...options }) => (void consent, options))(input.data.tiktok) : {};
		await tx
			.update(posts)
			.set({ status: "queued", title, caption, options: row.provider === "tiktok" ? tiktokOptions : row.post.options, scheduledAt: new Date(), lastError: null, updatedAt: new Date() })
			.where(eq(posts.id, row.post.id));
		authority.assertAuthorityCurrent();
		return { success: true as const };
	});
}

const bulkInput = z.object({ ownerId, ids: z.array(z.string().uuid()).min(1).max(100), action: z.enum(["dismiss", "retry"]) }).strict();
export async function updateAutopostPosts(principal: TrustedCreatorPrincipal, raw: unknown, client: DatabaseClient = db) {
	const input = bulkInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose posts.");
	return client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const from = input.data.action === "dismiss" ? ["awaiting_approval", "queued", "failed"] : ["failed"];
		const changed = await tx
			.update(posts)
			.set(
				input.data.action === "dismiss"
					? { status: "dismissed", updatedAt: new Date() }
					: {
							// A video the platform already has is looked up again instead of being uploaded twice.
							status: sql`CASE WHEN ${posts.externalId} IS NULL THEN 'queued' ELSE 'processing' END`,
							attempts: 0,
							lastError: null,
							scheduledAt: new Date(),
							updatedAt: new Date(),
						},
			)
			.where(and(eq(posts.creatorId, input.data.ownerId), inArray(posts.id, input.data.ids), inArray(posts.status, from)))
			.returning({ id: posts.id });
		if (!changed.length) return fail("CONFLICT", "This post changed in the meantime.");
		authority.assertAuthorityCurrent();
		return { success: true as const, changed: changed.length };
	});
}

/** Renders the exact video a waiting post would publish, so the person approving it can watch it first. */
export async function renderAutopostPreview(principal: TrustedCreatorPrincipal, raw: unknown, signal: AbortSignal, client: DatabaseClient = db) {
	const input = idInput.safeParse(raw);
	if (!input.success) return fail("INVALID_INPUT", "Choose a post.");
	const found = await client.transaction(async (tx) => {
		const authority = await authorizeLockedMutation(principal, input.data.ownerId, "creator:update", tx);
		const row = await ownedPost(tx, input.data.ownerId, input.data.id);
		const [automation] = await tx.select({ settings: automations.settings }).from(automations).where(eq(automations.creatorId, input.data.ownerId)).limit(1);
		authority.assertAuthorityCurrent();
		return row && { row, settings: parseAutopostSettings(automation?.settings) };
	});
	if (!found || found.row.post.status !== "awaiting_approval") return fail("CONFLICT", "This post was already handled.");
	const { row, settings } = found;
	const provider = row.provider as AutopostProvider;
	const clip = await readStoredClip(input.data.ownerId, row.post.clipId);
	if (!clip) return fail("RESOURCE_UNAVAILABLE", "The clip is no longer available on Twitch.");
	try {
		const video = await renderAutopostClip({ creatorId: input.data.ownerId, clip, layoutId: settings.layoutId, format: autopostVideoFormat(provider, settings.templates), provider, preview: true, signal });
		return { success: true as const, video };
	} catch (error) {
		signal.throwIfAborted();
		if (!(error instanceof AutopostError)) throw error;
		return fail("PROVIDER_UNAVAILABLE", error.code === "render_busy" || error.code === "rate_limited" ? "Clipify is busy right now. Try again in a minute." : error.code === "twitch_reconnect_required" ? "Reconnect Twitch so Clipify can download your clips." : "The video preview could not be created.");
	}
}
