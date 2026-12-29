/** @jest-environment node */
jest.mock("server-only", () => ({}));
import { GET } from "@/app/api/automations/videos/[token]/route";
import { hostAutopostVideo, removeHostedVideo } from "@/server/autopost/hosted-video";

const get = (url: string, range?: string) => GET(new Request(url, { headers: range ? { range } : {} }), { params: Promise.resolve({ token: new URL(url).pathname.split("/").pop()! }) });
const bytes = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

it("serves a video until the platform has collected it", async () => {
	const video = await hostAutopostVideo(bytes);
	video.assign("publish-1");
	const response = await get(video.url);
	expect(response.status).toBe(200);
	expect(Object.fromEntries(response.headers)).toMatchObject({ "content-type": "video/mp4", "content-length": "10", "cache-control": "private, no-store" });
	expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
	await removeHostedVideo("another-post");
	expect((await get(video.url)).status).toBe(200);
	await removeHostedVideo("publish-1");
	expect((await get(video.url)).status).toBe(404);
});

it.each([
	["bytes=2-4", 206, "bytes 2-4/10", [2, 3, 4]],
	["bytes=7-", 206, "bytes 7-9/10", [7, 8, 9]],
	["bytes=-2", 206, "bytes 8-9/10", [8, 9]],
	["bytes=5-99", 206, "bytes 5-9/10", [5, 6, 7, 8, 9]],
	["bytes=10-", 416, "bytes */10", []],
])("answers the range %s", async (range, status, contentRange, expected) => {
	const video = await hostAutopostVideo(bytes);
	const response = await get(video.url, range);
	expect([response.status, response.headers.get("content-range")]).toEqual([status, contentRange]);
	expect([...new Uint8Array(await response.arrayBuffer())]).toEqual(expected);
	await video.withdraw();
});

it("takes a video down after its time is up and does not serve unknown addresses", async () => {
	jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
	try {
		const video = await hostAutopostVideo(bytes);
		jest.advanceTimersByTime(66 * 60_000);
		expect((await get(video.url)).status).toBe(404);
		expect((await get(`https://clipify.us/api/automations/videos/${"a".repeat(43)}`)).status).toBe(404);
		expect((await get("https://clipify.us/api/automations/videos/__proto__")).status).toBe(404);
	} finally {
		jest.useRealTimers();
	}
});
