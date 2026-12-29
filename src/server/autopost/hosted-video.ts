import "server-only";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isProductionEnvironment } from "@lib/appEnvironment";
import { resolveBaseUrl } from "@lib/baseUrl";

/** TikTok gives up on a download after an hour. */
const LIFETIME_MS = 65 * 60_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type Hosted = { directory: string; publishId: string | null; requested: boolean; timer: ReturnType<typeof setTimeout> };

declare global {
	var __autopostHostedVideos: Map<string, Hosted> | undefined;
}

/** Shared by the scheduler and the route handler, which Next.js bundles separately. */
const videos = () => (globalThis.__autopostHostedVideos ??= new Map());
const file = (directory: string) => join(directory, "video.mp4");

/** TikTok only downloads from a verified domain, and that is the production one. Everywhere else it gets an upload. Instagram always downloads. */
export const hostsAutopostVideos = () => isProductionEnvironment();

async function remove(token: string) {
	const video = videos().get(token);
	if (!video) return;
	videos().delete(token);
	clearTimeout(video.timer);
	await rm(video.directory, { recursive: true, force: true }).catch(() => {});
}

/** Puts a finished video behind an address nobody can guess, until the platform has it or the time is up. */
export async function hostAutopostVideo(bytes: Uint8Array) {
	const token = randomBytes(32).toString("base64url");
	const directory = await mkdtemp(join(tmpdir(), "clipify-autopost-"));
	try {
		await writeFile(file(directory), bytes, { mode: 0o600 });
	} catch (error) {
		await rm(directory, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
	const timer = setTimeout(() => void remove(token), LIFETIME_MS);
	timer.unref?.();
	const video: Hosted = { directory, publishId: null, requested: false, timer };
	videos().set(token, video);
	return {
		url: new URL(`/api/automations/videos/${token}`, resolveBaseUrl()).href,
		/** Lets a later status check take the video down. */
		assign: (publishId: string) => void (video.publishId = publishId),
		/** Takes the video down and tells whether someone had already started to download it. */
		withdraw: async () => {
			await remove(token);
			return video.requested;
		},
	};
}

export async function removeHostedVideo(publishId: string) {
	for (const [token, video] of videos()) if (video.publishId === publishId) await remove(token);
}

export async function readHostedVideo(token: string) {
	const video = TOKEN.test(token) ? videos().get(token) : undefined;
	if (!video) return null;
	video.requested = true;
	return readFile(file(video.directory)).catch(() => null);
}
