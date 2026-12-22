import "server-only";
import sharp from "sharp";
import type { ExportFrameRate, ExportPreset } from "@lib/clipExportPreset";
import { clipifyWatermarkSvg, type CreatorBrand } from "@lib/overlayMetadata";
import { clipLayoutSchema, type clipLayerText, type ClipLayout } from "@lib/clipLayout";
import { compositionSchema, convertLegacyClipLayout, type ClipComposition } from "@lib/clipComposition";
import { compositionAssets } from "./clip-composition-render";
import { renderPreparedClip, type PreparedClip } from "./clip-ffmpeg";

type RenderContext = { avatar?: string; brand?: CreatorBrand; watermark?: boolean; preset?: ExportPreset; maxFrameRate?: ExportFrameRate; timeoutMs?: number };
let activeRenders = 0;

/** Draws everything ffmpeg needs besides the clip itself. */
export async function prepareClipLayout(layout: ClipLayout | ClipComposition, clip: Parameters<typeof clipLayerText>[1], signal: AbortSignal, context?: RenderContext): Promise<PreparedClip> {
	const composition = layout.version === 2 ? compositionSchema.parse(layout) : convertLegacyClipLayout(clipLayoutSchema.parse(layout));
	const assets = await compositionAssets(composition, clip, signal, context?.avatar, context?.brand);
	const watermark = context?.watermark ? await sharp(Buffer.from(clipifyWatermarkSvg())).png().toBuffer() : undefined;
	return { composition, assets, watermark, preset: context?.preset, maxFrameRate: context?.maxFrameRate, timeoutMs: context?.timeoutMs };
}

/** Runs one of the few renders this server allows at the same time. */
export async function withRenderSlot<T>(render: () => Promise<T>): Promise<T> {
	if (activeRenders >= 2) throw new Error("render_busy");
	activeRenders++;
	try {
		return await render();
	} finally {
		activeRenders--;
	}
}

/** All media travels through bounded pipes; no source, output or widget files are created. */
export async function renderClipLayout(bytes: Uint8Array, layout: ClipLayout | ClipComposition, clip: Parameters<typeof clipLayerText>[1], signal: AbortSignal, context?: RenderContext) {
	signal.throwIfAborted();
	return withRenderSlot(async () => renderPreparedClip(bytes, await prepareClipLayout(layout, clip, signal, context), signal));
}
