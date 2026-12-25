import { randomUUID } from "node:crypto";
import { downloadMedia } from "@/server/clip-media";
import { renderPreparedClip } from "@/server/clip-ffmpeg";
import { POLL_HOLD_MS, RENDER_JOBS_PATH, renderJobSchema, REPORT_INTERVAL_MS, WORKER_HEADER, type RenderJob, type RenderPoll } from "@/server/render-worker/protocol";

export type WorkerConfig = { url: string; token: string; name: string; capacity: number; cores: number };

/** Decoding and filters run next to the encoder, so a clip keeps about two cores busy for each encoder thread. More than four threads hardly help. */
export const encoderThreads = (cores: number, clips: number) => Math.min(4, Math.max(1, Math.floor(cores / clips / 2)));

const pause = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		if (signal.aborted) return resolve();
		const done = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal.addEventListener("abort", done, { once: true });
	});

export async function renderJob(job: RenderJob, threads = () => 1) {
	const signal = AbortSignal.timeout(job.timeoutMs + 30_000);
	const source = await downloadMedia(job.sourceUrl, signal);
	return renderPreparedClip(
		source,
		{
			composition: job.composition,
			assets: Object.fromEntries(Object.entries(job.assets).map(([id, image]) => [id, Buffer.from(image, "base64")])),
			watermark: job.watermark ? Buffer.from(job.watermark, "base64") : undefined,
			preset: job.preset ?? undefined,
			maxFrameRate: job.maxFrameRate,
			timeoutMs: job.timeoutMs,
			encoderThreads: threads(),
		},
		signal,
	);
}

/** Asks Clipify for clips until it is stopped, then finishes the ones it has. */
export async function runWorker(config: WorkerConfig, stop: AbortSignal, { render = renderJob, log = console.log, retryMs = 1000 }: { render?: typeof renderJob; log?: (message: string) => void; retryMs?: number } = {}) {
	const worker = randomUUID();
	const active = new Map<string, Promise<void>>();
	const headers = { Authorization: `Bearer ${config.token}`, [WORKER_HEADER]: worker };
	const jobsUrl = new URL(RENDER_JOBS_PATH, config.url).href;

	/** One retry covers a short interruption; after that Clipify renders the clip itself. */
	async function deliver(id: string, body: Uint8Array<ArrayBuffer> | string) {
		for (let attempt = 0; attempt < 2; attempt++) {
			if (attempt) await pause(retryMs * 2, new AbortController().signal);
			try {
				const response = await fetch(`${jobsUrl}/${id}`, { method: "PUT", headers: { ...headers, "Content-Type": typeof body === "string" ? "application/json" : "video/mp4" }, body, signal: AbortSignal.timeout(60_000), redirect: "error" });
				await response.body?.cancel();
				if (response.ok) return true;
				if (response.status < 500) return false;
			} catch {
				// Try once more.
			}
		}
		return false;
	}

	async function work(job: RenderJob) {
		const started = Date.now();
		try {
			// Asked after the download, when the other clips of a batch have arrived too.
			const bytes = await render(job, () => encoderThreads(config.cores, active.size));
			const delivered = await deliver(job.id, bytes);
			log(`${job.id} ${delivered ? "delivered" : "not accepted"} after ${((Date.now() - started) / 1000).toFixed(1)} s, ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);
		} catch (error) {
			const reason = (error instanceof Error && error.message) || "render_failed";
			await deliver(job.id, JSON.stringify({ error: reason.slice(0, 200) }));
			log(`${job.id} failed: ${reason}`);
		}
	}

	/** While it finishes its last clips the worker reports no free places. */
	async function poll(hold: AbortSignal) {
		const body: RenderPoll = { worker, name: config.name, capacity: config.capacity, active: [...active.keys()] };
		const response = await fetch(jobsUrl, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.any([hold, AbortSignal.timeout(POLL_HOLD_MS + 15_000)]), redirect: "error" });
		if (response.status === 204) return null;
		if (!response.ok) {
			await response.body?.cancel();
			throw new Error(response.status === 401 ? "Clipify refused the token (401). RENDER_WORKER_TOKEN must be the same on both sides." : `Clipify answered with ${response.status}`);
		}
		return renderJobSchema.parse(await response.json());
	}

	// Reports go out next to the open request, so Clipify notices within a minute when this worker is gone.
	const reports = setInterval(() => {
		if (active.size >= config.capacity) void poll(AbortSignal.timeout(5000)).catch(() => {});
	}, REPORT_INTERVAL_MS);

	let failures = 0;
	try {
		while (!stop.aborted) {
			if (active.size >= config.capacity) {
				await Promise.race([...active.values(), pause(REPORT_INTERVAL_MS, stop)]);
				continue;
			}
			try {
				const job = await poll(stop);
				if (failures) log("Connected to Clipify again");
				failures = 0;
				if (!job) continue;
				active.set(
					job.id,
					work(job).finally(() => active.delete(job.id)),
				);
			} catch (error) {
				if (stop.aborted) break;
				if (!failures++) log(`Not connected: ${error instanceof Error ? error.message : "unknown error"}. Trying again.`);
				await pause(Math.min(30_000, retryMs * 2 ** Math.min(failures, 5)), stop);
			}
		}
		if (active.size) log(`Stopping after ${active.size} running clips`);
		await Promise.all(active.values());
	} finally {
		clearInterval(reports);
	}
}
