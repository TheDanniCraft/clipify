import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const compositions = join(root, "src/compositions/clipify-shorts");
/** Everything in here is ignored by Git and can be rebuilt with shorts:setup. */
export const assets = join(root, "public/clipify-shorts");
export const output = join(root, "out/clipify-shorts");
export const python = join(root, "out/clipify-shorts/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

/** Folder names of all videos that have a narration script. */
export const videos = () => readdirSync(compositions).filter((name) => existsSync(join(compositions, name, "script.json")));

export function run(command, args, options = {}) {
	const result = spawnSync(command, args, { cwd: root, stdio: "inherit", encoding: "utf8", ...options });
	if (result.error) throw new Error(`${command} could not start: ${result.error.message}`);
	if (result.status !== 0) throw new Error(`${command} ${args[0]} failed${result.stderr ? `: ${result.stderr}` : ""}`);
	return result;
}
