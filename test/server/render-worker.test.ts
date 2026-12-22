/** @jest-environment node */
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { POST } from "@/app/api/render-worker/jobs/route";
import { PUT } from "@/app/api/render-worker/jobs/[id]/route";
import { completeRender, getRenderWorkerHealth, pollRenderJob, renderOnWorker, renderWorkerCapacity } from "@/server/render-worker/broker";
import { WORKER_HEADER, type RenderJob } from "@/server/render-worker/protocol";
import { isCompleteMp4 } from "@/server/clip-media";
import { renderPreparedClip } from "@/server/clip-ffmpeg";
import { createClipComposition } from "@lib/clipComposition";
import { encoderThreads, runWorker, renderJob } from "../../packages/worker/src/worker";
import { readConfig } from "../../packages/worker/src/config";

const token = "render-worker-test-token";
const input = (): Omit<RenderJob, "id"> => ({ sourceUrl: "https://production.assets.clips.twitchcdn.net/clip.mp4", composition: createClipComposition("desktop"), assets: {}, watermark: null, preset: null, maxFrameRate: 30, timeoutMs: 60_000 });
const poll = (worker: string, active: string[] = [], capacity = 1) => ({ worker, name: "test", capacity, active });
const never = new AbortController().signal;
const video = new Uint8Array([1, 2, 3]);
let fixture: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
	fixture = new Uint8Array(await readFile("test/fixtures/clips/export-audio.mp4"));
});
beforeEach(() => {
	globalThis.__renderWorkerState = undefined;
	process.env.RENDER_WORKER_TOKEN = token;
});
afterEach(() => {
	delete process.env.RENDER_WORKER_TOKEN;
	jest.restoreAllMocks();
});

describe("handing out clips", () => {
	it("gives a waiting worker the next clip and returns its video", async () => {
		const worker = randomUUID();
		const waiting = pollRenderJob(poll(worker), never);
		expect(renderWorkerCapacity()).toBe(1);
		const result = renderOnWorker(input(), never);
		const job = await waiting;
		expect(getRenderWorkerHealth()).toMatchObject({ connected: 1, capacity: 1, active: 1 });
		// Only the worker that has the clip may deliver it.
		expect(completeRender(job!.id, randomUUID(), video)).toBe(false);
		expect(completeRender(job!.id, worker, video)).toBe(true);
		expect(await result).toBe(video);
		expect(completeRender(job!.id, worker, video)).toBe(false);
		expect(getRenderWorkerHealth()).toMatchObject({ active: 0, succeeded: 1, failed: 0 });
	});

	it("answers without a clip when the worker is full or nothing comes up", async () => {
		expect(await pollRenderJob(poll(randomUUID(), [randomUUID()]), never)).toBeNull();
		expect(await pollRenderJob(poll(randomUUID()), never, 10)).toBeNull();
		// A request that already ended must not take the next clip with it.
		const closed = new AbortController();
		const waiting = pollRenderJob(poll(randomUUID()), closed.signal);
		closed.abort();
		expect(await waiting).toBeNull();
		await expect(renderOnWorker(input(), never, { pickupMs: 20, checkMs: 10 })).rejects.toThrow("no_worker");
	});

	it("takes a clip back when its worker is gone, lost it, reports an error or takes too long", async () => {
		const now = jest.spyOn(Date, "now");
		const start = 1_000_000;
		now.mockReturnValue(start);
		const hand = async (worker: string) => {
			const waiting = pollRenderJob(poll(worker), never);
			const result = renderOnWorker(input(), never, { checkMs: 5 });
			result.catch(() => {});
			return { result, job: (await waiting)! };
		};
		const gone = await hand(randomUUID());
		now.mockReturnValue(start + 61_000);
		await expect(gone.result).rejects.toThrow("worker_lost");
		expect(renderWorkerCapacity()).toBe(0);

		const forgetful = randomUUID();
		const lost = await hand(forgetful);
		now.mockReturnValue(start + 61_000 + 31_000);
		await pollRenderJob(poll(forgetful), never, 1);
		await expect(lost.result).rejects.toThrow("worker_lost");

		const broken = randomUUID();
		const failed = await hand(broken);
		completeRender(failed.job.id, broken, new Error("render_failed"));
		await expect(failed.result).rejects.toThrow("render_failed");

		const slow = randomUUID();
		const late = await hand(slow);
		globalThis.__renderWorkerState!.workers.get(slow)!.seenAt = start + 1_000_000;
		now.mockReturnValue(start + 92_000 + 121_000);
		await expect(late.result).rejects.toThrow("worker_timeout");
		expect(getRenderWorkerHealth().failed).toBe(4);
	});

	it("stops waiting when the post is cancelled", async () => {
		const stop = new AbortController();
		const result = renderOnWorker(input(), stop.signal);
		stop.abort(new Error("shutdown"));
		await expect(result).rejects.toThrow("shutdown");
		await expect(renderOnWorker(input(), stop.signal)).rejects.toThrow("shutdown");
	});
});

describe("endpoints", () => {
	const post = (body: unknown, auth = `Bearer ${token}`) => POST(new Request("http://localhost/api/render-worker/jobs", { method: "POST", headers: { authorization: auth }, body: JSON.stringify(body) }));
	const put = (id: string, worker: string, body: BodyInit, type = "video/mp4", auth = `Bearer ${token}`) => PUT(new Request(`http://localhost/api/render-worker/jobs/${id}`, { method: "PUT", headers: { authorization: auth, [WORKER_HEADER]: worker, "content-type": type }, body }), { params: Promise.resolve({ id }) });

	it("lets nobody in without the token, and nobody at all when none is set", async () => {
		expect((await post(poll(randomUUID()), "Bearer wrong")).status).toBe(401);
		expect((await put(randomUUID(), randomUUID(), "x", "video/mp4", "")).status).toBe(401);
		delete process.env.RENDER_WORKER_TOKEN;
		expect((await post(poll(randomUUID()), "Bearer undefined")).status).toBe(401);
		expect((await post(poll(randomUUID()), "Bearer ")).status).toBe(401);
	});

	it("accepts only complete videos for clips that are still wanted", async () => {
		expect((await post({ worker: "x" })).status).toBe(400);
		const worker = randomUUID();
		const result = renderOnWorker(input(), never);
		const job = await (await post(poll(worker))).json();
		expect((await post(poll(worker, [job.id]))).status).toBe(204);
		expect((await put(job.id, worker, "not a video")).status).toBe(400);
		expect((await put(job.id, randomUUID(), fixture)).status).toBe(410);
		expect((await put(job.id, worker, fixture)).status).toBe(204);
		expect((await put(job.id, worker, fixture)).status).toBe(410);
		expect((await result).length).toBe(fixture.length);
		const failing = renderOnWorker(input(), never);
		failing.catch(() => {});
		const next = await (await post(poll(worker))).json();
		expect((await put(next.id, worker, JSON.stringify({ error: "clip_unavailable" }), "application/json")).status).toBe(204);
		await expect(failing).rejects.toThrow("clip_unavailable");
	});
});

describe("worker", () => {
	let server: Server;
	let url: string;
	beforeEach(async () => {
		server = createServer(async (incoming, outgoing) => {
			const chunks: Buffer[] = [];
			for await (const chunk of incoming) chunks.push(chunk);
			const closed = new AbortController();
			outgoing.on("close", () => closed.abort());
			const request = new Request(`http://localhost${incoming.url}`, { method: incoming.method, headers: incoming.headers as Record<string, string>, body: Buffer.concat(chunks), signal: closed.signal });
			const response = incoming.method === "POST" ? await POST(request) : await PUT(request, { params: Promise.resolve({ id: incoming.url!.split("/").at(-1)! }) });
			outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
		}).listen(0, "127.0.0.1");
		await once(server, "listening");
		url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	afterEach(() => {
		server.closeAllConnections();
		server.close();
	});
	const connected = async (capacity: number) => {
		while (renderWorkerCapacity() !== capacity) await new Promise((resolve) => setTimeout(resolve, 10));
	};

	it("renders a clip with the same result as Clipify itself and finishes its work when stopped", async () => {
		const stop = new AbortController();
		const render = jest.fn((job: RenderJob) => renderPreparedClip(fixture, { composition: job.composition, assets: {}, maxFrameRate: job.maxFrameRate, timeoutMs: job.timeoutMs }, never));
		const running = runWorker({ url, token, name: "test", capacity: 2, cores: 1 }, stop.signal, { log: () => {}, render });
		await connected(2);
		const results = [renderOnWorker(input(), never), renderOnWorker(input(), never)];
		while (render.mock.calls.length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
		stop.abort();
		const videos = await Promise.all(results);
		expect(videos.every(isCompleteMp4)).toBe(true);
		const local = await renderPreparedClip(fixture, { composition: input().composition, assets: {}, maxFrameRate: 30 }, never);
		expect(Buffer.from(videos[0]).equals(Buffer.from(local))).toBe(true);
		await running;
	}, 60_000);

	it("reports a clip it cannot render and carries on", async () => {
		const stop = new AbortController();
		const log = jest.fn();
		let calls = 0;
		const running = runWorker({ url, token, name: "test", capacity: 1, cores: 1 }, stop.signal, {
			log,
			render: async () => {
				if (!calls++) throw new Error("clip_unavailable");
				return fixture;
			},
		});
		await connected(1);
		await expect(renderOnWorker(input(), never)).rejects.toThrow("clip_unavailable");
		expect((await renderOnWorker(input(), never)).length).toBe(fixture.length);
		stop.abort();
		await running;
		expect(log.mock.calls.flat().join("\n")).toMatch(/failed: clip_unavailable[\s\S]*delivered/);
	});

	it("keeps trying when Clipify is unavailable and names a wrong token once", async () => {
		const stop = new AbortController();
		const log = jest.fn();
		const running = runWorker({ url, token: "wrong", name: "test", capacity: 1, cores: 1 }, stop.signal, { log, retryMs: 1 });
		await new Promise((resolve) => setTimeout(resolve, 200));
		stop.abort();
		await running;
		expect(log).toHaveBeenCalledTimes(1);
		expect(log.mock.calls[0][0]).toContain("RENDER_WORKER_TOKEN");
	});

	it("gives a single clip more cores than several at the same time", async () => {
		const stop = new AbortController();
		const downloads: (() => void)[] = [];
		const used: number[] = [];
		const render = async (_job: RenderJob, threads = () => 1) => {
			await new Promise<void>((resolve) => downloads.push(resolve));
			used.push(threads());
			return fixture;
		};
		const arrived = async (count: number) => {
			while (downloads.length < count) await new Promise((resolve) => setTimeout(resolve, 10));
			downloads.splice(0).forEach((finish) => finish());
		};
		const delivered = jest.fn();
		const running = runWorker({ url, token, name: "test", capacity: 2, cores: 8 }, stop.signal, { log: delivered, render });
		await connected(2);
		const single = renderOnWorker(input(), never);
		await arrived(1);
		await single;
		while (!delivered.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 10));
		const batch = [renderOnWorker(input(), never), renderOnWorker(input(), never)];
		await arrived(2);
		await Promise.all(batch);
		expect(used).toEqual([4, 2, 2]);
		stop.abort();
		await running;
	});

	it("downloads only from Twitch", async () => {
		await expect(renderJob({ ...input(), id: randomUUID(), sourceUrl: "https://example.com/clip.mp4" })).rejects.toThrow("download_unavailable");
	});
});

it("explains missing settings and sends the token only over HTTPS", () => {
	const env = { CLIPIFY_URL: "https://clipify.us/", RENDER_WORKER_TOKEN: "secret", WORKER_NAME: "hel1", WORKER_CONCURRENCY: "4" };
	expect(readConfig(env, 8)).toEqual({ url: "https://clipify.us", token: "secret", name: "hel1", capacity: 4, cores: 8 });
	expect(readConfig({ ...env, WORKER_CONCURRENCY: undefined, CLIPIFY_URL: "http://127.0.0.1:3000" })).toMatchObject({ url: "http://127.0.0.1:3000", capacity: 2 });
	expect(() => readConfig({ ...env, CLIPIFY_URL: undefined })).toThrow("CLIPIFY_URL");
	expect(() => readConfig({ ...env, CLIPIFY_URL: "http://clipify.us" })).toThrow("https");
	expect(() => readConfig({ ...env, RENDER_WORKER_TOKEN: "" })).toThrow("RENDER_WORKER_TOKEN");
	expect(() => readConfig({ ...env, WORKER_CONCURRENCY: "0" })).toThrow("WORKER_CONCURRENCY");
});

it("shares the cores between the running clips", () => {
	expect([1, 2, 3, 4].map((clips) => encoderThreads(8, clips))).toEqual([4, 2, 1, 1]);
	expect(encoderThreads(1, 4)).toBe(1);
	expect(encoderThreads(64, 1)).toBe(4);
});
