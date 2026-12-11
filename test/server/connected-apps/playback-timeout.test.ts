/** @jest-environment node */
jest.mock("server-only", () => ({}));
const token = jest.fn();
const reserve = jest.fn();
jest.mock("@/server/tokens", () => ({ getAccessTokenResultInternal: (...args: unknown[]) => token(...args) }));
jest.mock("@/server/clip-download-limit", () => ({ reserveTwitchClipDownloadRequest: (...args: unknown[]) => reserve(...args) }));
jest.mock("@lib/instanceHealth", () => ({ incrementClipFetchFallback: jest.fn(), incrementClipFetchFallbackReason: jest.fn(), incrementClipFetchRateLimited: jest.fn(), incrementClipFetchV1: jest.fn(), incrementClipFetchV2: jest.fn(), recordTwitchRateLimit: jest.fn() }));
jest.mock("@lib/operationalHealth", () => ({ operationalCount: jest.fn() }));
import axios from "axios";
import { resolveLightTwitchClipPlaybackUrl, resolveTwitchClipPlaybackUrl } from "@/server/clip-playback-resolver";

beforeEach(() => {
	jest.restoreAllMocks();
	token.mockReset();
	reserve.mockReset().mockResolvedValue({ allowed: true });
});

test("bounds the authenticated Twitch playback request", async () => {
	token.mockResolvedValue({ token: { accessToken: "token", scope: ["channel:manage:clips"] } });
	const get = jest.spyOn(axios, "get").mockResolvedValue({ status: 200, headers: {}, data: { data: [{ clip_id: "ClipA", landscape_download_url: "https://production.assets.clips.twitchcdn.net/a.mp4" }] } } as never);
	await expect(resolveTwitchClipPlaybackUrl("ClipA", "creator")).resolves.toContain("twitchcdn.net");
	expect(get).toHaveBeenCalledWith("https://api.twitch.tv/helix/clips/downloads", expect.objectContaining({ signal: expect.any(AbortSignal), timeout: 10_000 }));
});

test("bounds the GraphQL fallback with the caller's cancellation signal", async () => {
	token.mockResolvedValue({ token: null, reason: "missing" });
	const parent = new AbortController();
	const post = jest.spyOn(axios, "post").mockResolvedValue({ data: [{ data: { clip: { videoQualities: [{ quality: "1080", sourceURL: "https://production.assets.clips.twitchcdn.net/a.mp4" }], playbackAccessToken: { signature: "signature", value: "token" } } } }] } as never);
	await expect(resolveTwitchClipPlaybackUrl("ClipA", "creator", parent.signal)).resolves.toContain("twitchcdn.net");
	const request = post.mock.calls[0]?.[2];
	expect(request).toEqual(expect.objectContaining({ signal: expect.any(AbortSignal), timeout: 10_000 }));
	parent.abort();
	expect(request?.signal?.aborted).toBe(true);
});

const qualities = (...heights: string[]) => ({ data: [{ data: { clip: { videoQualities: heights.map((quality) => ({ quality, sourceURL: `https://clips.test/${quality}.mp4` })), playbackAccessToken: { signature: "signature", value: "token" } } } }] }) as never;

test("small players get 720p, or the next smaller version, without using the download API", async () => {
	const get = jest.spyOn(axios, "get");
	const post = jest
		.spyOn(axios, "post")
		.mockResolvedValueOnce(qualities("1080", "720", "480"))
		.mockResolvedValueOnce(qualities("480", "1080"));
	await expect(resolveLightTwitchClipPlaybackUrl("ClipA", "creator")).resolves.toContain("/720.mp4");
	await expect(resolveLightTwitchClipPlaybackUrl("ClipA", "creator")).resolves.toContain("/480.mp4");
	expect(post).toHaveBeenCalledTimes(2);
	expect(get).not.toHaveBeenCalled();
});

test("small players fall back to the full clip", async () => {
	token.mockResolvedValue({ token: { accessToken: "token", scope: ["channel:manage:clips"] } });
	jest.spyOn(axios, "post").mockRejectedValue(new Error("offline"));
	jest.spyOn(axios, "get").mockResolvedValue({ status: 200, headers: {}, data: { data: [{ clip_id: "ClipA", landscape_download_url: "https://clips.test/full.mp4" }] } } as never);
	await expect(resolveLightTwitchClipPlaybackUrl("ClipA", "creator")).resolves.toBe("https://clips.test/full.mp4");
});
