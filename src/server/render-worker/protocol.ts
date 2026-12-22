import { z } from "zod";
import { compositionSchema } from "@lib/clipComposition";
import { exportPresetSchema } from "@lib/clipExportPreset";

// The contract between Clipify and the render worker (packages/worker), used by both sides.
const png = z.base64().max(4 * 1024 * 1024);

export const RENDER_JOBS_PATH = "/api/render-worker/jobs";
/** How long Clipify keeps a request for work open. Shorter than the timeouts of proxies in between. */
export const POLL_HOLD_MS = 25_000;
/** A busy worker still reports this often. */
export const REPORT_INTERVAL_MS = 10_000;

export const renderPollSchema = z.object({
	worker: z.uuid(),
	name: z.string().min(1).max(100),
	capacity: z.number().int().min(1).max(32),
	/** Jobs the worker has and has not delivered yet. */
	active: z.array(z.uuid()).max(32),
});
export type RenderPoll = z.infer<typeof renderPollSchema>;

export const renderJobSchema = z.object({
	id: z.uuid(),
	sourceUrl: z.url().max(8192),
	composition: compositionSchema,
	assets: z.record(z.string(), png),
	watermark: png.nullable(),
	preset: exportPresetSchema.nullable(),
	maxFrameRate: z.union([z.literal(30), z.literal(60)]),
	timeoutMs: z.number().int().min(1000).max(600_000),
});
export type RenderJob = z.infer<typeof renderJobSchema>;

export const renderFailureSchema = z.object({ error: z.string().min(1).max(200) });
export const WORKER_HEADER = "x-render-worker";
