import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { autopostConnectionsTable, settingsTable, usersTable } from "@/db/schema";
import { creatorPageUrl } from "@lib/creatorPage";
import { withStreamingConnection } from "@/server/runner/provider-connections";
import { cleanYouTubeText, youtubeOptionsSchema } from "@lib/autopost";
import { AutopostError, type RenderedClip } from "./render";
import { withAutopostConnection } from "./connections";
import { hostAutopostVideo, hostsAutopostVideos, removeHostedVideo } from "./hosted-video";
import { postDiscordClip } from "./discord";
import { providerFetch, providerStatusError, readProviderJson } from "./http";

export type PublishTarget = { creatorId: string; provider: "discord" | "youtube" | "tiktok" | "instagram"; connectionId: string | null; runnerConnectionId: string | null; target: string | null; privacy: string };
export type PublishPost = { id: string; title: string; caption: string; clipUrl: string; thumbnailUrl?: string | null; options: Record<string, unknown>; externalId: string | null };
export type PublishResult = { status: "posted"; externalId: string; externalUrl: string | null } | { status: "processing"; externalId: string };

async function publishDiscord(target: PublishTarget, post: PublishPost, video: () => Promise<RenderedClip>, signal: AbortSignal): Promise<PublishResult> {
	if (!target.target) throw new AutopostError("discord_channel_missing", false);
	const [server] = target.connectionId
		? await db
				.select({ id: autopostConnectionsTable.externalId })
				.from(autopostConnectionsTable)
				.where(and(eq(autopostConnectionsTable.id, target.connectionId), eq(autopostConnectionsTable.ownerId, target.creatorId)))
				.limit(1)
		: [];
	if (!server) throw new AutopostError("connection_missing", false);
	const [creator] = await db.select({ username: usersTable.username, pageEnabled: settingsTable.creatorPageEnabled }).from(usersTable).leftJoin(settingsTable, eq(settingsTable.id, usersTable.id)).where(eq(usersTable.id, target.creatorId)).limit(1);
	const moreClipsUrl = creator && creator.pageEnabled !== false ? creatorPageUrl(creator.username) : null;
	const rendered = await video();
	// Discord allows 25 characters and drops a repeated message with the same nonce for a few minutes.
	const nonce = createHash("sha256").update(post.id).digest("base64url").slice(0, 25);
	const message = await postDiscordClip({ nonce, guildId: server.id, channelId: target.target, title: post.title, caption: post.caption, clipUrl: post.clipUrl, moreClipsUrl, thumbnailUrl: post.thumbnailUrl, video: rendered.bytes, style: post.options, signal });
	return { status: "posted", externalId: message.id, externalUrl: message.url };
}

const youtubeError = z.object({ error: z.object({ errors: z.array(z.object({ reason: z.string() })).optional() }) });
async function publishYouTube(target: PublishTarget, post: PublishPost, video: () => Promise<RenderedClip>, signal: AbortSignal): Promise<PublishResult> {
	if (!target.runnerConnectionId) throw new AutopostError("connection_missing", false);
	const rendered = await video();
	// Only the token comes from the locked connection; the upload must not hold a transaction open.
	const connection = await db.transaction((tx) => withStreamingConnection(tx, target.creatorId, target.runnerConnectionId!, async ({ accessToken }) => accessToken));
	if (!connection.success) throw new AutopostError(connection.error === "RECONNECT_REQUIRED" ? "youtube_reconnect_required" : "youtube_unavailable", connection.error !== "RECONNECT_REQUIRED");
	const accessToken = connection.value;
	const videoId = await (async () => {
		const parsedOptions = youtubeOptionsSchema.safeParse(post.options);
		const options = parsedOptions.success ? parsedOptions.data : youtubeOptionsSchema.parse({});
		const metadata = { snippet: { title: cleanYouTubeText(post.title) || "Clip", description: cleanYouTubeText(post.caption), categoryId: options.category }, status: { privacyStatus: target.privacy, selfDeclaredMadeForKids: options.madeForKids } };
		const start = await providerFetch(`https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${options.notifySubscribers}`, {
			method: "POST",
			signal,
			headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": rendered.mimeType, "X-Upload-Content-Length": String(rendered.bytes.length) },
			body: JSON.stringify(metadata),
		});
		if (!start.ok) {
			const reason = youtubeError.safeParse(await readProviderJson(start, signal));
			const code = reason.success ? reason.data.error.errors?.[0]?.reason : undefined;
			// The quota belongs to Clipify and is shared by everyone; the upload limit belongs to this channel.
			if (code === "quotaExceeded") throw new AutopostError("youtube_quota");
			if (code === "uploadLimitExceeded") throw new AutopostError("youtube_channel_limit");
			throw providerStatusError("youtube", start.status);
		}
		await start.body?.cancel();
		const location = start.headers.get("location");
		if (!location || !location.startsWith("https://www.googleapis.com/upload/youtube/v3/videos")) throw new AutopostError("youtube_unavailable");
		const upload = await providerFetch(location, { method: "PUT", signal, timeoutMs: 300000, headers: { "Content-Type": rendered.mimeType }, body: rendered.bytes as BodyInit });
		const parsed = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{6,20}$/) }).safeParse(await readProviderJson(upload, signal));
		if (!upload.ok || !parsed.success) throw providerStatusError("youtube", upload.status);
		return parsed.data.id;
	})();
	return { status: "posted", externalId: videoId, externalUrl: `https://www.youtube.com/shorts/${videoId}` };
}

const tiktokEnvelope = <T extends z.ZodTypeAny>(data: T) => z.object({ data, error: z.object({ code: z.string(), message: z.string().optional() }) });
export const tiktokPrivacyLevels = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"] as const;
export const tiktokPostOptionsSchema = z.object({ privacyLevel: z.enum(tiktokPrivacyLevels), disableComment: z.boolean(), disableDuet: z.boolean(), disableStitch: z.boolean(), brandContent: z.boolean().default(false), brandOrganic: z.boolean().default(false) });

/** Refusals the creator can act on; TikTok answers all of them with the same status. */
const tiktokRefusals: Record<string, string> = {
	unaudited_client_can_only_post_to_private_accounts: "tiktok_private_account_required",
	spam_risk_too_many_posts: "tiktok_post_limit",
	reached_active_user_cap: "tiktok_user_cap",
	url_ownership_unverified: "tiktok_domain_unverified",
};

/** TikTok reports some problems in the body of a successful answer. */
function tiktokError(body: unknown, status: number) {
	const parsed = z.object({ error: z.object({ code: z.string() }) }).safeParse(body);
	const code = parsed.success ? parsed.data.error.code : "";
	if (Object.hasOwn(tiktokRefusals, code)) return new AutopostError(tiktokRefusals[code], false);
	if (code === "access_token_invalid") return new AutopostError("tiktok_reconnect_required", false);
	if (code === "scope_not_authorized" || code === "scope_permission_missed") return new AutopostError("tiktok_permission_denied", false);
	if (code === "rate_limit_exceeded") return new AutopostError("tiktok_rate_limited");
	if (code === "internal_error") return new AutopostError("tiktok_unavailable");
	return providerStatusError("tiktok", status < 400 ? 400 : status);
}

/** The approval screen must show these before a TikTok post (Content Sharing Guidelines). */
export async function readTikTokCreatorInfo(creatorId: string, connectionId: string, signal: AbortSignal) {
	return withAutopostConnection(creatorId, connectionId, signal, async ({ accessToken }) => {
		const response = await providerFetch("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", { method: "POST", signal, headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" } });
		const body = await readProviderJson(response, signal);
		const parsed = tiktokEnvelope(z.object({ creator_nickname: z.string(), creator_username: z.string().optional(), creator_avatar_url: z.string().optional(), privacy_level_options: z.array(z.string()), comment_disabled: z.boolean(), duet_disabled: z.boolean(), stitch_disabled: z.boolean(), max_video_post_duration_sec: z.number() })).safeParse(body);
		if (!response.ok || !parsed.success || parsed.data.error.code !== "ok") throw tiktokError(body, response.status);
		return parsed.data.data;
	});
}

async function publishTikTok(target: PublishTarget, post: PublishPost, video: () => Promise<RenderedClip>, signal: AbortSignal): Promise<PublishResult> {
	if (!target.connectionId) throw new AutopostError("connection_missing", false);
	const options = tiktokPostOptionsSchema.safeParse(post.options);
	if (!options.success) throw new AutopostError("tiktok_approval_required", false);
	return withAutopostConnection(target.creatorId, target.connectionId, signal, async ({ accessToken }) => {
		const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" };
		if (post.externalId) {
			const status = await providerFetch("https://open.tiktokapis.com/v2/post/publish/status/fetch/", { method: "POST", signal, headers, body: JSON.stringify({ publish_id: post.externalId }) });
			const body = await readProviderJson(status, signal);
			const parsed = tiktokEnvelope(z.object({ status: z.string(), fail_reason: z.string().optional(), publicaly_available_post_id: z.array(z.union([z.string(), z.number()])).optional() })).safeParse(body);
			if (!status.ok || !parsed.success || parsed.data.error.code !== "ok") throw tiktokError(body, status.status);
			if (parsed.data.data.status !== "PROCESSING_DOWNLOAD") await removeHostedVideo(post.externalId);
			if (parsed.data.data.status === "FAILED") throw new AutopostError("tiktok_processing_failed", false);
			if (parsed.data.data.status !== "PUBLISH_COMPLETE") return { status: "processing", externalId: post.externalId };
			const postId = parsed.data.data.publicaly_available_post_id?.[0];
			return { status: "posted", externalId: post.externalId, externalUrl: postId ? `https://www.tiktok.com/@/video/${postId}` : null };
		}
		const rendered = await video();
		const size = rendered.bytes.length;
		const hosted = hostsAutopostVideos() ? await hostAutopostVideo(rendered.bytes) : null;
		try {
			const init = await providerFetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
				method: "POST",
				signal,
				headers,
				body: JSON.stringify({
					post_info: { title: post.caption, privacy_level: options.data.privacyLevel, disable_comment: options.data.disableComment, disable_duet: options.data.disableDuet, disable_stitch: options.data.disableStitch, brand_content_toggle: options.data.brandContent, brand_organic_toggle: options.data.brandOrganic, video_cover_timestamp_ms: 1000 },
					source_info: hosted ? { source: "PULL_FROM_URL", video_url: hosted.url } : { source: "FILE_UPLOAD", video_size: size, chunk_size: size, total_chunk_count: 1 },
				}),
			});
			const body = await readProviderJson(init, signal);
			const parsed = tiktokEnvelope(z.object({ publish_id: z.string().min(1).max(128), upload_url: z.string().url().optional() })).safeParse(body);
			if (!init.ok || !parsed.success || parsed.data.error.code !== "ok") throw tiktokError(body, init.status);
			const { publish_id: publishId, upload_url: uploadAddress } = parsed.data.data;
			if (hosted) {
				hosted.assign(publishId);
				return { status: "processing", externalId: publishId };
			}
			const uploadUrl = uploadAddress ? new URL(uploadAddress) : null;
			if (uploadUrl?.protocol !== "https:" || !uploadUrl.hostname.endsWith(".tiktokapis.com")) throw new AutopostError("tiktok_unavailable");
			const upload = await providerFetch(uploadUrl, { method: "PUT", signal, timeoutMs: 300000, headers: { "Content-Type": rendered.mimeType, "Content-Range": `bytes 0-${size - 1}/${size}` }, body: rendered.bytes as BodyInit });
			await upload.body?.cancel();
			if (!upload.ok) throw providerStatusError("tiktok", upload.status);
			return { status: "processing", externalId: publishId };
		} catch (error) {
			// TikTok's answer can get lost after it accepted the post. Without the video that post fails; once the
			// download has started, only the creator can tell whether it went through.
			if (await hosted?.withdraw()) throw new AutopostError("interrupted", false);
			throw error;
		}
	});
}

const GRAPH = "https://graph.instagram.com/v23.0";
/** Meta answers most problems with status 400 and explains them in a code. */
function instagramError(body: unknown, status: number) {
	const parsed = z.object({ error: z.object({ code: z.number() }) }).safeParse(body);
	const code = parsed.success ? parsed.data.error.code : null;
	if (code === 190) return new AutopostError("instagram_reconnect_required", false);
	if (code === 10 || (code !== null && code >= 200 && code < 300)) return new AutopostError("instagram_permission_denied", false);
	if (code === 9) return new AutopostError("instagram_post_limit", false);
	if (code !== null && [4, 17, 32, 613].includes(code)) return new AutopostError("instagram_rate_limited");
	// 9004: Instagram could not reach the video.
	if (code !== null && [-2, -1, 1, 2, 9004].includes(code)) return new AutopostError("instagram_unavailable");
	return providerStatusError("instagram", status < 400 ? 400 : status);
}
const NOT_READY = z.object({ error: z.object({ code: z.literal(9007) }) });

/** Instagram collects the video first; it only becomes visible with `media_publish`, so a lost answer before that is harmless. */
async function publishInstagram(target: PublishTarget, post: PublishPost, video: () => Promise<RenderedClip>, signal: AbortSignal): Promise<PublishResult> {
	if (!target.connectionId) throw new AutopostError("connection_missing", false);
	return withAutopostConnection(target.creatorId, target.connectionId, signal, async ({ accessToken, externalId: userId }) => {
		const headers = { Authorization: `Bearer ${accessToken}` };
		const send = (path: string, fields: Record<string, string>) => providerFetch(`${GRAPH}/${userId}/${path}`, { method: "POST", signal, headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
		if (post.externalId) {
			const response = await providerFetch(`${GRAPH}/${post.externalId}?fields=status_code`, { signal, headers });
			const body = await readProviderJson(response, signal);
			const parsed = z.object({ status_code: z.string() }).safeParse(body);
			if (!response.ok || !parsed.success) throw instagramError(body, response.status);
			const status = parsed.data.status_code;
			if (status === "IN_PROGRESS") return { status: "processing", externalId: post.externalId };
			await removeHostedVideo(post.externalId);
			// Published by an earlier attempt whose answer got lost.
			if (status === "PUBLISHED") return { status: "posted", externalId: post.externalId, externalUrl: null };
			if (status !== "FINISHED") throw new AutopostError("instagram_processing_failed", false);
			const publish = await send("media_publish", { creation_id: post.externalId });
			const published = await readProviderJson(publish, signal);
			if (NOT_READY.safeParse(published).success) return { status: "processing", externalId: post.externalId };
			const media = z.object({ id: z.string() }).safeParse(published);
			if (!publish.ok || !media.success) throw instagramError(published, publish.status);
			// The Reel is online from here on, with or without its link.
			const link = await providerFetch(`${GRAPH}/${media.data.id}?fields=permalink`, { signal, headers })
				.then((answer) => readProviderJson(answer, signal))
				.catch(() => null);
			const permalink = z.object({ permalink: z.string().url() }).safeParse(link);
			return { status: "posted", externalId: media.data.id, externalUrl: permalink.success ? permalink.data.permalink : null };
		}
		const hosted = await hostAutopostVideo((await video()).bytes);
		try {
			const create = await send("media", { media_type: "REELS", video_url: hosted.url, caption: post.caption, share_to_feed: "true" });
			const body = await readProviderJson(create, signal);
			const container = z.object({ id: z.string().regex(/^\d{1,40}$/) }).safeParse(body);
			if (!create.ok || !container.success) throw instagramError(body, create.status);
			hosted.assign(container.data.id);
			return { status: "processing", externalId: container.data.id };
		} catch (error) {
			await hosted.withdraw();
			throw error;
		}
	});
}

export function publishAutopost(target: PublishTarget, post: PublishPost, video: () => Promise<RenderedClip>, signal: AbortSignal): Promise<PublishResult> {
	switch (target.provider) {
		case "discord":
			return publishDiscord(target, post, video, signal);
		case "youtube":
			return publishYouTube(target, post, video, signal);
		case "tiktok":
			return publishTikTok(target, post, video, signal);
		case "instagram":
			return publishInstagram(target, post, video, signal);
	}
}
