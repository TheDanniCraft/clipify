// bun run shorts:render Clipped            all formats, with and without music, plus covers
// bun run shorts:render Clipped 9x16       one format
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { output, run } from "./lib.mjs";

const [video, only] = process.argv.slice(2);
if (!video) throw new Error("Usage: bun run shorts:render <Video> [9x16|4x5|16x9]");
const formats = only ? [only] : ["9x16", "4x5", "16x9"];
const target = join(output, video);
const work = join(target, "work");
mkdirSync(work, { recursive: true });
const remotion = (...args) => run(process.execPath, ["x", "remotion", ...args, "--log=error"]);

/** Two-pass loudness: -14 LUFS, -1.5 dBTP. */
function master(picture, sound, file) {
	const chain = "acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=9";
	const { stderr } = run("ffmpeg", ["-hide_banner", "-i", sound, "-vn", "-af", `${chain}:print_format=json`, "-f", "null", "-"], { stdio: "pipe" });
	const m = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1));
	const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
	run("ffmpeg", ["-v", "error", "-y", "-i", picture, "-i", sound, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `${chain}:${measured}`, "-ar", "48000", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", file]);
	console.log(file);
}

const site = join(work, "site");
const silent = join(work, "no-music.wav");
const props = join(work, "no-music.json");
writeFileSync(props, JSON.stringify({ bgm: false }));
remotion("bundle", "src/index.ts", `--out-dir=${site}`);
remotion("render", site, `${video}-${formats[0]}`, silent, `--props=${props}`);
for (const format of formats) {
	const raw = join(work, `${format}.mp4`);
	remotion("render", site, `${video}-${format}`, raw, "--codec=h264", "--crf=17", "--jpeg-quality=95", "--pixel-format=yuv420p", "--color-space=bt709", "--concurrency=60%");
	master(raw, raw, join(target, `${format}.mp4`));
	master(raw, silent, join(target, `${format}-no-music.mp4`));
	remotion("still", site, `${video}-thumb-${format}`, join(target, `cover-${format}.png`));
}
rmSync(work, { recursive: true });
