// Rebuilds everything that is not committed: font, music, sound effects, voice model, narration.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { assets, output, python, run, videos } from "./lib.mjs";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const list = JSON.parse(await readFile(new URL("./assets.json", import.meta.url), "utf8"));

await Promise.all(
	list.map(async ({ path, url, sha256 }) => {
		const target = join(assets, path);
		const present = await readFile(target).catch(() => null);
		if (present && hash(present) === sha256) return;
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${path}: HTTP ${response.status} from ${url}`);
		const bytes = Buffer.from(await response.arrayBuffer());
		if (hash(bytes) !== sha256) throw new Error(`${path}: checksum mismatch. The file at ${url} changed; review it before updating assets.json.`);
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, bytes);
		console.log(`downloaded ${basename(path)}`);
	}),
);

if (!existsSync(python)) {
	await mkdir(output, { recursive: true });
	run(process.platform === "win32" ? "python" : "python3", ["-m", "venv", join(output, ".venv")]);
}
run(python, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "-r", "scripts/clipify-shorts/requirements.txt"]);
for (const video of videos()) run(python, ["scripts/clipify-shorts/voice.py", "speak", video]);
console.log("Setup complete.");
