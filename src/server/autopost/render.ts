import "server-only";
import { showsClipifyMark, type AutopostProvider } from "@lib/autopost";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { usersTable } from "@/db/schema";
import { getAccessTokenResultInternal } from "@/server/tokens";
import { downloadMedia, EXPORT_LIMITS } from "@/server/clip-export";
import { readBoundedResponse } from "@lib/clipExport";
import { maxExportFrameRate } from "@lib/clipExportPreset";
import { renderClipLayout } from "@/server/clip-layout-render";
import { readCreatorBrand } from "@/server/creator-brand";
import { resolveUserEntitlements } from "@lib/entitlements";
import { readAutopostLayout } from "./layout";
import { fastStart } from "./fast-start";
import { measureAutopostRender } from "./health";
import { publicClip } from "@/server/resources/clip-discovery";
import type { providerClipSchema } from "@/server/resources/clip-validation";
import { captureUnexpectedError } from "@lib/sentryServer";
import { reserveClipSourceTransfer, reserveTwitchClipDownloadRequest } from "@/server/clip-download-limit";

export class AutopostError extends Error {
	constructor(
		readonly code: string,
		readonly retryable = true,
	) {
		super(code);
	}
}

const downloadsSchema = z.object({ data: z.array(z.object({ clip_id: z.string(), landscape_download_url: z.string().nullable().optional(), portrait_download_url: z.string().nullable().optional() })).max(10) });

async function clipDownloadUrl(creatorId: string, clipId: string, signal: AbortSignal) {
	const { token, reason } = await getAccessTokenResultInternal(creatorId);
	if (reason === "user_disabled") throw new AutopostError("creator_unavailable", false);
	// Twitch refused or did not answer; only a missing connection or permission needs the creator at once.
	if (reason === "refresh_failed") throw new AutopostError("twitch_token_unavailable");
	if (!token || !token.scope?.some((scope) => scope === "channel:manage:clips" || scope === "editor:manage:clips")) throw new AutopostError("twitch_reconnect_required", false);
	const capacity = await reserveTwitchClipDownloadRequest(creatorId);
	if (!capacity.allowed) throw new AutopostError("rate_limited");
	const url = new URL("https://api.twitch.tv/helix/clips/downloads");
	url.searchParams.set("broadcaster_id", creatorId);
	url.searchParams.set("editor_id", creatorId);
	url.searchParams.set("clip_id", clipId);
	const response = await fetch(url, { headers: { Authorization: `Bearer ${token.accessToken}`, "Client-Id": process.env.TWITCH_CLIENT_ID ?? "" }, signal, redirect: "error" });
	if (response.status === 401 || response.status === 403) {
		await response.body?.cancel();
		throw new AutopostError("twitch_reconnect_required", false);
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new AutopostError(response.status === 429 ? "rate_limited" : "twitch_unavailable");
	}
	const payload = downloadsSchema.parse(JSON.parse(new TextDecoder().decode(await readBoundedResponse(response, EXPORT_LIMITS.providerResponse, signal))));
	const item = payload.data.find((entry) => entry.clip_id === clipId);
	if (!item?.landscape_download_url) throw new AutopostError("clip_unavailable", false);
	return item.landscape_download_url;
}

/** Nobody waits in front of these renders, so a long clip on a busy server may take longer than an export. */
const RENDER_TIMEOUT_MS = 180_000;

export type RenderedClip = { bytes: Uint8Array; mimeType: "video/mp4" };

/** Downloads the clip and renders it in the requested shape with the creator's layout and, where the platform allows it, the Clipify mark. */
export async function renderAutopostClip(input: { creatorId: string; clip: z.infer<typeof providerClipSchema>; layoutId: string | null; format: "desktop" | "mobile"; provider: AutopostProvider; busy?: boolean; signal: AbortSignal }): Promise<RenderedClip> {
	const { creatorId, clip, signal } = input;
	const [creator] = await db.select({ id: usersTable.id, plan: usersTable.plan, avatar: usersTable.avatar, disabled: usersTable.disabled }).from(usersTable).where(eq(usersTable.id, creatorId)).limit(1);
	if (!creator || creator.disabled) throw new AutopostError("creator_unavailable", false);
	const url = await clipDownloadUrl(creatorId, clip.id, signal);
	const transfer = await reserveClipSourceTransfer(creatorId);
	if (!transfer.allowed) throw new AutopostError("rate_limited");
	let source: Uint8Array;
	try {
		source = await downloadMedia(url, signal);
	} catch (error) {
		signal.throwIfAborted();
		const code = error instanceof Error ? error.message : "download_unavailable";
		throw new AutopostError(code, code !== "clip_unavailable" && code !== "file_size_limit");
	}
	const [layout, { brand }, entitlement] = await Promise.all([readAutopostLayout(creatorId, input.layoutId, clip.id, input.format), readCreatorBrand(creatorId), resolveUserEntitlements(creator)]);
	try {
		const bytes = await measureAutopostRender(() => renderClipLayout(source, layout, publicClip(clip), signal, { avatar: creator.avatar, brand: brand ?? undefined, watermark: showsClipifyMark(input.provider, entitlement.proAccess, layout.watermark), timeoutMs: RENDER_TIMEOUT_MS, maxFrameRate: maxExportFrameRate(entitlement.proAccess && !input.busy), ...(input.provider === "discord" || input.provider === "youtube" ? { preset: { id: input.provider } } : {}) }));
		return { bytes: await fastStart(bytes, signal), mimeType: "video/mp4" };
	} catch (error) {
		signal.throwIfAborted();
		if (error instanceof Error && error.message === "render_busy") throw new AutopostError("render_busy");
		captureUnexpectedError(new Error(`Autopost render failed for a ${Math.round(clip.duration)} second clip`, { cause: error }), "autopost", "render-clip");
		throw new AutopostError("render_failed", false);
	}
}
