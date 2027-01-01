// bun run shorts:stills Clipped-9x16:20,530,900 Clipped-16x9:530 [--safe]
// Writes half-size stills and one contact sheet. --safe tints what TikTok, Shorts and Reels cover in 9:16.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "@remotion/bundler";
import { ensureBrowser, getCompositions, openBrowser, renderStill } from "@remotion/renderer";
import { SAFE } from "../../src/compositions/clipify-shorts/shared/format.ts";
import { output, root, run } from "./lib.mjs";

const args = process.argv.slice(2);
const safe = args.includes("--safe");
const jobs = args
	.filter((arg) => arg !== "--safe")
	.flatMap((arg) =>
		arg
			.split(":")[1]
			.split(",")
			.map((frame) => ({ id: arg.split(":")[0], frame: Number(frame) })),
	);
const folder = join(output, "stills");
mkdirSync(folder, { recursive: true });

await ensureBrowser();
const serveUrl = await bundle({ entryPoint: join(root, "src/index.ts") });
const browser = await openBrowser("chrome");
const compositions = await getCompositions(serveUrl, { puppeteerInstance: browser });
const files = jobs.map(({ id, frame }) => join(folder, `${id}-${frame}.png`));
await Promise.all(
	[0, 1, 2, 3].map(async (worker) => {
		for (let i = worker; i < jobs.length; i += 4) {
			const composition = compositions.find(({ id }) => id === jobs[i].id);
			if (!composition) throw new Error(`Unknown composition ${jobs[i].id}`);
			await renderStill({ composition, serveUrl, puppeteerInstance: browser, frame: jobs[i].frame, output: files[i], scale: 0.5 });
		}
	}),
);
await browser.close({ silent: true });

const box = (x, y, w, h) => `drawbox=${x / 2}:${y / 2}:${w / 2}:${h / 2}:red@0.35:fill`;
const overlay = [box(0, 0, 1080, SAFE.top), box(0, 1920 - SAFE.bottom, 1080, SAFE.bottom), box(0, SAFE.top, SAFE.left, 1920 - SAFE.top - SAFE.bottom), box(1080 - SAFE.right, SAFE.top, SAFE.right, 1920 - SAFE.top - SAFE.bottom)].join(",");
const columns = Math.min(6, files.length);
const cells = jobs.map(({ id }, i) => `[${i}:v]${safe && id.endsWith("9x16") ? `${overlay},` : ""}scale=320:570:force_original_aspect_ratio=decrease,pad=332:582:6:6:gray[v${i}]`).join(";");
const layout = files.map((_, i) => `${(i % columns) * 332}_${Math.floor(i / columns) * 582}`).join("|");
const sheet = join(folder, "sheet.png");
const stack = files.length > 1 ? `${files.map((_, i) => `[v${i}]`).join("")}xstack=inputs=${files.length}:layout=${layout}:fill=gray` : "[v0]null";
run("ffmpeg", ["-v", "error", "-y", ...files.flatMap((file) => ["-i", file]), "-filter_complex", `${cells};${stack}`, "-frames:v", "1", sheet]);
console.log(sheet);
process.exit(0);
