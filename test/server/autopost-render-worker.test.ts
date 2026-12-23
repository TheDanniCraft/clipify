/** @jest-environment node */
jest.mock("server-only", () => ({}));
const creator = { id: "creator", plan: "pro", avatar: null, disabled: false };
jest.mock("@/db/client", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [creator] }) }) }) } }));
jest.mock("@/server/tokens", () => ({ getAccessTokenResultInternal: async () => ({ token: { accessToken: "token", scope: ["channel:manage:clips"] } }) }));
jest.mock("@/server/clip-download-limit", () => ({ reserveClipSourceTransfer: async () => ({ allowed: true }), reserveTwitchClipDownloadRequest: async () => ({ allowed: true }) }));
jest.mock("@/server/creator-brand", () => ({ readCreatorBrand: async () => ({ brand: null }) }));
jest.mock("@lib/entitlements", () => ({ resolveUserEntitlements: async () => ({ proAccess: true }) }));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: jest.fn() }));
jest.mock("@/server/resources/clip-discovery", () => ({ publicClip: (clip: { title: string }) => ({ title: clip.title }) }));
jest.mock("@/server/autopost/layout", () => ({ readAutopostLayout: async () => jest.requireActual("@lib/clipComposition").createClipComposition("desktop") }));
jest.mock("@/server/autopost/fast-start", () => ({ fastStart: async (bytes: Uint8Array) => bytes }));
jest.mock("@/server/autopost/health", () => ({ measureAutopostRender: (render: () => Promise<unknown>) => render() }));
jest.mock("@/server/autopost/runs", () => ({ processAutopostPosts: jest.fn(), processAutopostRuns: jest.fn() }));
jest.mock("@/server/render-worker/broker", () => ({ renderWorkerCapacity: jest.fn(() => 0), renderOnWorker: jest.fn() }));
jest.mock("@/server/clip-ffmpeg", () => ({ renderPreparedClip: jest.fn() }));
jest.mock("@/server/clip-export", () => ({ ...jest.requireActual("@/server/clip-media") }));
import { readFileSync } from "node:fs";
import { renderAutopostClip } from "@/server/autopost/render";
import { publishDuePosts } from "@/server/autopost/scheduler";
import { processAutopostPosts } from "@/server/autopost/runs";
import { renderOnWorker, renderWorkerCapacity } from "@/server/render-worker/broker";
import { renderPreparedClip } from "@/server/clip-ffmpeg";

const source = "https://production.assets.clips.twitchcdn.net/clip.mp4";
const clip = { id: "clip", title: "Clip", duration: 10 } as Parameters<typeof renderAutopostClip>[0]["clip"];
const render = (options: { preview?: boolean; signal?: AbortSignal } = {}) => renderAutopostClip({ creatorId: "creator", clip, layoutId: null, format: "desktop", provider: "discord", signal: new AbortController().signal, ...options });
const remote = jest.mocked(renderOnWorker);
const local = jest.mocked(renderPreparedClip);
const made = (value: number) => new Uint8Array([value]);

beforeEach(() => {
	jest.clearAllMocks();
	jest.spyOn(console, "warn").mockImplementation(() => {});
	local.mockResolvedValue(made(1));
	jest.mocked(renderWorkerCapacity).mockReturnValue(0);
	global.fetch = jest.fn(async (url: string | URL | Request) => (new URL(url instanceof Request ? url.url : url).hostname === "api.twitch.tv" ? Response.json({ data: [{ clip_id: "clip", landscape_download_url: source }] }) : new Response(readFileSync("test/fixtures/clips/export-audio.mp4")))) as typeof fetch;
});

it("renders here without a worker", async () => {
	expect((await render()).bytes).toEqual(made(1));
	expect(remote).not.toHaveBeenCalled();
});

it("uses a connected worker and does not download the clip itself", async () => {
	jest.mocked(renderWorkerCapacity).mockReturnValue(4);
	remote.mockResolvedValue(made(2));
	expect((await render()).bytes).toEqual(made(2));
	expect(remote.mock.calls[0][0]).toMatchObject({ sourceUrl: source, preset: { id: "discord" }, maxFrameRate: 60 });
	expect(local).not.toHaveBeenCalled();
	expect(global.fetch).toHaveBeenCalledTimes(1);
});

it("renders here when the worker does not deliver, but not after the post was cancelled", async () => {
	jest.mocked(renderWorkerCapacity).mockReturnValue(4);
	remote.mockRejectedValue(new Error("worker_lost"));
	expect((await render()).bytes).toEqual(made(1));
	const stop = new AbortController();
	remote.mockImplementation(async () => {
		stop.abort(new Error("shutdown"));
		throw new Error("shutdown");
	});
	await expect(render({ signal: stop.signal })).rejects.toThrow("shutdown");
	expect(local).toHaveBeenCalledTimes(1);
});

it("renders automatic posts here one after another while a preview does not wait", async () => {
	let finish = () => {};
	local.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(made(3)))));
	const first = render();
	while (!local.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 5));
	const second = render();
	expect((await render({ preview: true })).bytes).toEqual(made(1));
	expect(local).toHaveBeenCalledTimes(2);
	finish();
	expect((await first).bytes).toEqual(made(3));
	await second;
	expect(local).toHaveBeenCalledTimes(3);
});

it("publishes as many posts at once as the workers have places", async () => {
	const process = jest.mocked(processAutopostPosts);
	process.mockResolvedValue(3);
	await publishDuePosts();
	expect(process.mock.calls).toEqual([[]]);
	process.mockClear();
	jest.mocked(renderWorkerCapacity).mockReturnValue(4);
	let running = 0;
	let most = 0;
	let left = 6;
	process.mockImplementation(async () => {
		most = Math.max(most, ++running);
		await new Promise((resolve) => setTimeout(resolve, 5));
		running--;
		return left-- > 0 ? 1 : 0;
	});
	await publishDuePosts();
	expect(most).toBe(4);
	expect(process.mock.calls[0]).toEqual([{ batchSize: 1 }]);
	process.mockRejectedValueOnce(new Error("database"));
	await expect(publishDuePosts()).rejects.toThrow("database");
});
