/** @jest-environment node */
jest.mock("server-only", () => ({}));
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fastStart } from "@/server/autopost/fast-start";

const boxes = (bytes: Uint8Array) => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const names: string[] = [];
	for (let at = 0; at + 8 <= bytes.length; at += view.getUint32(at)) names.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
	return names;
};

it("moves the index of a rendered video to the front", async () => {
	const directory = mkdtempSync(join(tmpdir(), "clipify-fast-start-"));
	try {
		const file = join(directory, "clip.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-f", "lavfi", "-i", "sine", "-t", "0.4", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", file]);
		const source = new Uint8Array(readFileSync(file));
		expect(boxes(source).indexOf("moov")).toBeGreaterThan(boxes(source).indexOf("mdat"));
		const result = boxes(await fastStart(source, new AbortController().signal));
		expect(result.indexOf("moov")).toBeLessThan(result.indexOf("mdat"));
		await expect(fastStart(source, AbortSignal.abort())).rejects.toThrow();
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}, 30000);
