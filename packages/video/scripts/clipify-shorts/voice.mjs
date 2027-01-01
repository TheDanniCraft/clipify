// bun run shorts:voice <video>                     narration + word times for one video
// bun run shorts:voice <video> --try am_fenrir     listening sample only, nothing in the video changes
import { python, run } from "./lib.mjs";

const [video, flag, voice] = process.argv.slice(2);
if (!video) throw new Error("Usage: bun run shorts:voice <video folder> [--try <voice>]");
if (flag === "--try") run(python, ["scripts/clipify-shorts/voice.py", "speak", video, voice]);
else for (const step of ["speak", "words"]) run(python, ["scripts/clipify-shorts/voice.py", step, video]);
