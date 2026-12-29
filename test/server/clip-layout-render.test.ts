/** @jest-environment node */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderClipLayout } from "@/server/clip-layout-render";
import { defaultClipLayout } from "@lib/clipLayout";
it("renders playable full and stacked portrait MP4s with audio and literal hostile-looking metadata", async () => {
	const dir = await mkdtemp(join(tmpdir(), "clipify-render-test-"));
	try {
		const input = join(dir, "source.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=15,setsar=1", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "0.3", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", input]);
		const bytes = new Uint8Array(await readFile(input));
		for (const mode of ["full", "stacked"] as const) {
			const rendered = await renderClipLayout(bytes, { ...defaultClipLayout, mode, textLayers: [{ field: "title", x: 5, y: 85, size: 24 }] }, { title: "hello: %{shell}; [x]'世界" }, AbortSignal.timeout(15000));
			const file = join(dir, `${mode}.mp4`);
			await writeFile(file, rendered);
			const result = JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-show_streams", "-of", "json", file], { encoding: "utf8" }));
			expect(result.streams.find((s: { codec_type: string }) => s.codec_type === "video")).toMatchObject({ width: 720, height: 1280, sample_aspect_ratio: "1:1" });
			expect(result.streams.some((s: { codec_type: string }) => s.codec_type === "audio")).toBe(true);
			const timing = result.streams.find((s: { codec_type: string }) => s.codec_type === "video");
			expect(Number(timing.start_time)).toBeLessThan(1 / 30);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 30000);
it("starts FFmpeg without the server's own variables, which can be too large for Linux to pass on", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const spy = jest.spyOn(cp, "spawn").mockImplementation(() => {
		const child = new EventEmitter();
		queueMicrotask(() => child.emit("error", new Error("not started")));
		return child as never;
	});
	process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = "x".repeat(150_000);
	try {
		await expect(renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(1000))).rejects.toThrow("render_failed");
		expect(spy.mock.calls[0][2].env).toEqual({ NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH });
	} finally {
		delete process.env.__NEXT_PRIVATE_STANDALONE_CONFIG;
		spy.mockRestore();
	}
});
it("rejects invalid media and a cancelled render", async () => {
	await expect(renderClipLayout(new Uint8Array([1, 2, 3]), defaultClipLayout, { title: "bad" }, AbortSignal.timeout(5000))).rejects.toThrow();
	const controller = new AbortController();
	controller.abort();
	await expect(renderClipLayout(new Uint8Array(), defaultClipLayout, { title: "bad" }, controller.signal)).rejects.toThrow();
});

it("cleans up process failures and releases capacity for subsequent renders", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const spy = jest.spyOn(cp, "spawn").mockImplementation(() => {
		const child = new EventEmitter();
		queueMicrotask(() => child.emit("error", new Error("failed to start")));
		return child as never;
	});
	try {
		for (let i = 0; i < 3; i++) await expect(renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(1000))).rejects.toThrow("render_failed");
	} finally {
		spy.mockRestore();
	}
});
it("caps concurrent renders and returns a retryable busy result", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const children: InstanceType<typeof EventEmitter>[] = [];
	const spy = jest.spyOn(cp, "spawn").mockImplementation(() => {
		const child = new EventEmitter();
		children.push(child);
		return child as never;
	});
	try {
		const first = renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(5000));
		const second = renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(5000));
		const results = Promise.allSettled([first, second]);
		await expect(renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(5000))).rejects.toThrow("render_busy");
		while (children.length < 2) await new Promise((r) => setTimeout(r, 5));
		children.forEach((child) => child.emit("close", 1));
		expect((await results).every((r) => r.status === "rejected")).toBe(true);
	} finally {
		spy.mockRestore();
	}
});

it("rejects oversized or incomplete piped output before returning media", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const bytes = new Uint8Array(await readFile("test/fixtures/runner/presentation.mp4"));
	for (const size of [32 * 1024 * 1024, 1]) {
		const spawn = jest.spyOn(cp, "spawn").mockImplementation(() => {
			const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: jest.fn() });
			queueMicrotask(() => {
				child.stdout.emit("data", Buffer.alloc(size));
				child.emit("close", 0);
			});
			return child as never;
		});
		try {
			await expect(renderClipLayout(bytes, defaultClipLayout, { title: "Bounded output" }, AbortSignal.timeout(15000))).rejects.toThrow("file_size_limit");
		} finally {
			spawn.mockRestore();
		}
	}
}, 30000);
it("renders a 60 fps clip again at 30 fps only when the first video is too large", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const source = new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=640x360:r=60", "-t", "0.3", "-c:v", "libx264", "-threads", "1", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]));
	const render = () => renderClipLayout(source, defaultClipLayout, { title: "Long clip" }, AbortSignal.timeout(15000), { maxFrameRate: 60 });
	const frameRate = (video: Uint8Array) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", "-"], { input: video, encoding: "utf8" }).trim();
	expect(frameRate(await render())).toBe("60/1");
	const spawn = jest.spyOn(cp, "spawn");
	const endWith = (bytes: number, code: number) =>
		spawn.mockImplementationOnce(() => {
			const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: jest.fn() });
			queueMicrotask(() => {
				child.stdout.emit("data", Buffer.alloc(bytes));
				child.emit("close", code);
			});
			return child as never;
		});
	try {
		endWith(32 * 1024 * 1024, 0);
		expect(frameRate(await render())).toBe("30/1");
		expect(spawn).toHaveBeenCalledTimes(2);
		spawn.mockClear();
		endWith(0, 1);
		await expect(render()).rejects.toThrow("render_failed");
		expect(spawn).toHaveBeenCalledTimes(1);
	} finally {
		spawn.mockRestore();
	}
}, 30000);
it("does not require writable temporary media storage", async () => {
	// Storage independence needs a real encode, not the unrelated 30-second playback fixture.
	const source = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=640x360:r=15", "-t", "0.3", "-c:v", "libx264", "-threads", "1", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]);
	const fs = (await import("node:fs/promises")).default;
	const mkdir = jest.spyOn(fs, "mkdtemp").mockRejectedValue(new Error("read-only storage"));
	try {
		await expect(renderClipLayout(new Uint8Array(source), defaultClipLayout, { title: "Storage-free" }, AbortSignal.timeout(15000))).resolves.toBeInstanceOf(Uint8Array);
	} finally {
		mkdir.mockRestore();
	}
}, 20000);

it("renders three independent video crops and widgets in Desktop and Mobile without losing audio", async () => {
	const dir = await mkdtemp(join(tmpdir(), "clipify-composition-test-"));
	try {
		const input = join(dir, "source.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=640x360:r=15", "-f", "lavfi", "-i", "sine=frequency=440", "-vf", "drawbox=x=480:y=0:w=160:h=120:color=red:t=fill,drawbox=x=0:y=270:w=320:h=90:color=lime:t=fill", "-t", "0.3", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", input]);
		const bytes = new Uint8Array(await readFile(input));
		for (const format of ["desktop", "mobile"] as const) {
			const layout = {
				version: 2 as const,
				format,
				layers: [
					{ id: "game", kind: "video" as const, label: "Game", source: { x: 0, y: 0, w: 0.5, h: 0.5 }, frame: { x: 0, y: 0, w: 0.5, h: 0.5 } },
					{ id: "camera", kind: "video" as const, label: "Camera", source: { x: 0.75, y: 0, w: 0.25, h: 1 / 3 }, frame: { x: 0.5, y: 0, w: 0.25, h: 1 / 3 } },
					{ id: "killfeed", kind: "video" as const, label: "Killfeed", source: { x: 0, y: 0.75, w: 0.5, h: 0.25 }, frame: { x: 0, y: 0.75, w: 0.5, h: 0.25 } },
					{ id: "title", kind: "title" as const, label: "Title", fontSize: 24, frame: { x: 0.5, y: 0.5, w: 0.5, h: 0.2 } },
				],
			};
			const output = await renderClipLayout(bytes, layout as any, { title: "literal %{shell}; [x]' title" }, AbortSignal.timeout(15000));
			const file = join(dir, `${format}.mp4`);
			await writeFile(file, output);
			const streams = JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-show_streams", "-of", "json", file], { encoding: "utf8" })).streams;
			const width = format === "desktop" ? 1280 : 720,
				height = format === "desktop" ? 720 : 1280;
			expect(streams.find((s: any) => s.codec_type === "video")).toMatchObject({ width, height });
			expect(streams.some((s: any) => s.codec_type === "audio")).toBe(true);
			const rgb = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 5 * 1024 * 1024 });
			for (const [x, y, color] of [
				[0.25, 0.25, 2],
				[0.625, 1 / 6, 0],
				[0.25, 0.875, 1],
			]) {
				const offset = (Math.floor(y * height) * width + Math.floor(x * width)) * 3;
				expect(rgb[offset + color]).toBeGreaterThan(200);
				expect(rgb[offset + ((color + 1) % 3)]).toBeLessThan(30);
			}
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 30000);
it("renders the authorized channel logo and rejects untrusted or non-image logo sources", async () => {
	const dir = await mkdtemp(join(tmpdir(), "clipify-logo-test-"));
	const originalFetch = globalThis.fetch;
	try {
		const input = join(dir, "source.mp4"),
			logo = join(dir, "logo.png");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=320x180:r=15", "-t", "0.2", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-y", input]);
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=16x16", "-frames:v", "1", "-threads", "1", "-y", logo]);
		const bytes = new Uint8Array(await readFile(input)),
			image = new Uint8Array(await readFile(logo));
		const fetchMock = jest.fn().mockResolvedValue(new Response(image, { headers: { "content-type": "image/png" } }));
		globalThis.fetch = fetchMock;
		const { createClipComposition } = await import("@lib/clipComposition");
		const layout = createClipComposition("desktop");
		layout.layers.push({ id: "logo", kind: "logo", label: "Channel logo", frame: { x: 0.5, y: 0.1, w: 0.2, h: (0.2 * 1280) / 720 } });
		layout.layers.push({ id: "channel", kind: "channel", label: "Channel name", fontSize: 24, frame: { x: 0.1, y: 0.6, w: 0.75, h: 0.18 } });
		const avatar = "https://static-cdn.jtvnw.net/jtv_user_pictures/fixture-profile_image-300x300.png";
		const rendered = await renderClipLayout(bytes, layout, { title: "Logo", broadcasterName: "Streamer" }, AbortSignal.timeout(15000), { avatar });
		const out = join(dir, "logo-output.mp4");
		await writeFile(out, rendered);
		const rgb = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 5 * 1024 * 1024 });
		const badgeAvatar = (480 * 1280 + 180) * 3;
		expect([...rgb.subarray(badgeAvatar, badgeAvatar + 3)].every((n) => n > 230)).toBe(true);
		const badgeBackground = (450 * 1280 + 1000) * 3;
		expect(rgb[badgeBackground]).toBeLessThan(30);
		expect(rgb[badgeBackground + 2]).toBeGreaterThan(40);
		expect(rgb[badgeBackground + 2]).toBeLessThan(130);
		const offset = (200 * 1280 + 760) * 3;
		expect([...rgb.subarray(offset, offset + 3)].every((n) => n > 230)).toBe(true);
		expect(fetchMock).toHaveBeenCalledWith(new URL(avatar), expect.objectContaining({ redirect: "manual", cache: "no-store" }));
		const fallback = await renderClipLayout(bytes, { ...layout, widgetTheme: { themeTextColor: "#000000", themeBackgroundColor: "#ffffff", themeAccentColor: "#7C3AED", borderSize: 0, borderRadius: 10 }, layers: layout.layers.filter((layer) => layer.kind !== "logo") }, { title: "No avatar" }, AbortSignal.timeout(15000));
		const fallbackPath = join(dir, "fallback.mp4");
		await writeFile(fallbackPath, fallback);
		const fallbackPixels = execFileSync("ffmpeg", ["-v", "error", "-i", fallbackPath, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { maxBuffer: 5 * 1024 * 1024 });
		expect(fallbackPixels[(496 * 1280 + 155) * 3]).toBeGreaterThan(80);
		expect([...fallbackPixels.subarray(badgeBackground, badgeBackground + 3)].every((n) => n > 230)).toBe(true);
		await expect(renderClipLayout(bytes, layout, { title: "Bad" }, AbortSignal.timeout(1000), { avatar: "http://127.0.0.1/private" })).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		fetchMock.mockResolvedValueOnce(new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }));
		await expect(renderClipLayout(bytes, layout, { title: "Bad" }, AbortSignal.timeout(1000), { avatar })).rejects.toThrow();
	} finally {
		globalThis.fetch = originalFetch;
		await rm(dir, { recursive: true, force: true });
	}
}, 30000);

it("normalizes JPEG/WebP logos and rejects spoofed, oversized or inaccessible image sources", async () => {
	const originalFetch = globalThis.fetch;
	const fetchMock = jest.fn();
	globalThis.fetch = fetchMock;
	const { readClipCompositionLogo } = await import("../../src/server/clip-composition-render");
	const sharp = (await import("sharp")).default;
	const avatar = "https://static-cdn.jtvnw.net/logo";
	const signal = AbortSignal.timeout(15000);
	try {
		for (const format of ["jpeg", "webp"] as const) {
			const bytes = await sharp({ create: { width: 16, height: 8, channels: 3, background: "#fff" } })
				[format]()
				.toBuffer();
			fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(bytes), { headers: { "content-type": `image/${format}; charset=binary` } }));
			const logo = await readClipCompositionLogo(avatar, signal);
			expect(await sharp(logo).metadata()).toMatchObject({ format: "png", width: 16, height: 8 });
		}
		for (const url of [undefined, "https://user:pass@static-cdn.jtvnw.net/logo", "https://static-cdn.jtvnw.net:444/logo", "https://private.invalid/logo"]) await expect(readClipCompositionLogo(url, signal)).rejects.toThrow();
		for (const response of [new Response(null, { status: 404 }), new Response("x"), new Response("x", { headers: { "content-type": "image/png" } }), new Response(new Uint8Array([137, 80, 78, 71, 0, 0, 0, 0, 0, 0, 0, 0]), { headers: { "content-type": "image/png" } })]) {
			fetchMock.mockResolvedValueOnce(response);
			await expect(readClipCompositionLogo(avatar, signal)).rejects.toThrow();
		}
		const oversized = await sharp({ create: { width: 1001, height: 1000, channels: 3, background: "#fff" } })
			.png()
			.toBuffer();
		fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(oversized), { headers: { "content-type": "image/png" } }));
		await expect(readClipCompositionLogo(avatar, signal)).rejects.toThrow();
	} finally {
		globalThis.fetch = originalFetch;
	}
}, 30000);

it("burns the non-layer watermark into composed pixels and lets the account brand override local colors", async () => {
	const { createClipComposition } = await import("@lib/clipComposition");
	const { creatorBrandSchema, DEFAULT_WIDGET_THEME } = await import("@lib/overlayMetadata");
	const sharp = (await import("sharp")).default;
	const dir = await mkdtemp(join(tmpdir(), "clipify-brand-pixel-"));
	try {
		const input = join(dir, "source.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:size=640x360:rate=15", "-t", "0.2", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-y", input]);
		const layout = createClipComposition("desktop");
		layout.layers.push({ id: "title", kind: "title", label: "Clip info", fontSize: 32, frame: { x: 0, y: 0, w: 0.5, h: 0.2 } });
		layout.widgetTheme = { ...DEFAULT_WIDGET_THEME, themeBackgroundColor: "#ffffff" };
		const bytes = new Uint8Array(await readFile(input));
		const brand = creatorBrandSchema.parse({ themeBackgroundColor: "#ff0000" });
		const samples = [];
		for (const watermark of [false, true]) {
			const result = await renderClipLayout(bytes, layout, { title: "A clip" }, AbortSignal.timeout(20000), { brand, watermark });
			const file = join(dir, `${watermark}.mp4`);
			await writeFile(file, result);
			const png = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"]);
			const pixel = await sharp(png).extract({ left: 100, top: 100, width: 1, height: 1 }).raw().toBuffer();
			expect(pixel[0]).toBeGreaterThan(200);
			expect(pixel[1]).toBeLessThan(30);
			const patch = await sharp(png).extract({ left: 1072, top: 553, width: 192, height: 52 }).removeAlpha().raw().toBuffer();
			samples.push(patch.reduce((sum, value) => sum + value, 0) / patch.length);
		}
		layout.layers[1] = { ...layout.layers[1], appearance: { themeBackgroundColor: "#00ff00", borderRadius: 24 } } as (typeof layout.layers)[number];
		const overridden = await renderClipLayout(bytes, layout, { title: "A clip" }, AbortSignal.timeout(20000), { brand });
		const overriddenFile = join(dir, "override.mp4");
		await writeFile(overriddenFile, overridden);
		const png = execFileSync("ffmpeg", ["-v", "error", "-i", overriddenFile, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"]);
		const green = await sharp(png).extract({ left: 100, top: 100, width: 1, height: 1 }).raw().toBuffer();
		expect(green[1]).toBeGreaterThan(200);
		expect(green[0]).toBeLessThan(30);

		expect(samples[1]).toBeGreaterThan(samples[0] + 5);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 45000);

it("keeps Channel info exportable when its optional avatar is unavailable, while requiring explicit logo assets", async () => {
	const { compositionFilterGraph } = await import("@/server/clip-composition-render");
	const { createClipComposition } = await import("@lib/clipComposition");
	const dir = await mkdtemp(join(tmpdir(), "clipify-avatar-fallback-"));
	const fetcher = jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
	const layout = createClipComposition("desktop");
	layout.layers.push({ id: "channel", kind: "channel", label: "Channel info", fontSize: 32, frame: { x: 0, y: 0, w: 0.5, h: 0.15 } });
	try {
		const fallback = (await compositionFilterGraph(layout, { title: "Clip", broadcasterName: "Creator" }, AbortSignal.timeout(5000), "https://static-cdn.jtvnw.net/missing.png")).images[0];
		expect(fallback.equals((await compositionFilterGraph(layout, { title: "Clip", broadcasterName: "Creator" }, AbortSignal.timeout(5000))).images[0])).toBe(true);
		layout.layers.push({ id: "logo", kind: "logo", label: "Logo", frame: { x: 0, y: 0.5, w: 0.1, h: 0.1 } });
		await expect(compositionFilterGraph(layout, { title: "Clip" }, AbortSignal.timeout(5000), "https://static-cdn.jtvnw.net/missing.png")).rejects.toThrow("render_failed");
		layout.layers.pop();
		const stopped = new AbortController();
		fetcher.mockImplementation(async () => {
			stopped.abort();
			throw Error("aborted");
		});
		await expect(compositionFilterGraph(layout, { title: "Clip" }, stopped.signal, "https://static-cdn.jtvnw.net/missing.png")).rejects.toThrow("aborted");
	} finally {
		fetcher.mockRestore();
		await rm(dir, { recursive: true, force: true });
	}
});

it("moves encoded branding from bottom-right to top-left after eight seconds", async () => {
	const { createClipComposition } = await import("@lib/clipComposition");
	const sharp = (await import("sharp")).default;
	const dir = await mkdtemp(join(tmpdir(), "clipify-moving-brand-"));
	try {
		const input = join(dir, "input.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:size=640x360:rate=5", "-t", "8.3", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-y", input]);
		const bytes = await renderClipLayout(new Uint8Array(await readFile(input)), createClipComposition("desktop"), { title: "Clip" }, AbortSignal.timeout(30000), { watermark: true });
		const output = join(dir, "output.mp4");
		await writeFile(output, bytes);
		for (const [time, left, top, emptyLeft, emptyTop] of [
			[0, 1072, 553, 16, 182],
			[8.1, 16, 182, 1072, 553],
		]) {
			const png = execFileSync("ffmpeg", ["-v", "error", "-ss", String(time), "-i", output, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"]);
			const average = async (x: number, y: number) => {
				const data = await sharp(png).extract({ left: x, top: y, width: 192, height: 52 }).removeAlpha().raw().toBuffer();
				return data.reduce((n, v) => n + v, 0) / data.length;
			};
			expect(await average(left, top)).toBeGreaterThan((await average(emptyLeft, emptyTop)) + 5);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 45000);

it("places encoded branding in clear space instead of over a widget", async () => {
	const { createClipComposition } = await import("@lib/clipComposition");
	const sharp = (await import("sharp")).default;
	const dir = await mkdtemp(join(tmpdir(), "clipify-clear-brand-"));
	try {
		const input = join(dir, "input.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:size=640x360:rate=5", "-t", "0.3", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-y", input]);
		const layout = createClipComposition("desktop");
		layout.layers.push({ id: "blocked-corner", label: "Channel", kind: "channel", fontSize: 32, frame: { x: 0.75, y: 0.72, w: 0.25, h: 0.28 }, appearance: { themeTextColor: "#ff0000", themeBackgroundColor: "#ff0000", borderRadius: 0 } });
		const output = join(dir, "output.mp4");
		await writeFile(output, await renderClipLayout(new Uint8Array(await readFile(input)), layout, { title: "Clip" }, AbortSignal.timeout(20000), { watermark: true }));
		const png = execFileSync("ffmpeg", ["-v", "error", "-i", output, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"]);
		const clear = await sharp(png).extract({ left: 16, top: 182, width: 192, height: 52 }).removeAlpha().raw().toBuffer();
		expect(clear.reduce((total, value) => total + value, 0) / clear.length).toBeGreaterThan(5);
		const corner = await sharp(png).extract({ left: 1072, top: 553, width: 192, height: 52 }).removeAlpha().raw().toBuffer();
		for (let index = 0; index < corner.length; index += 3) {
			expect(corner[index + 1]).toBeLessThan(35);
			expect(corner[index + 2]).toBeLessThan(35);
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
it("records a bounded renderer diagnostic without exposing it in the export error", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const diagnostic = jest.spyOn(console, "error").mockImplementation(() => {});
	const spawn = jest.spyOn(cp, "spawn").mockImplementation(() => {
		const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
		queueMicrotask(() => {
			child.stderr.emit("data", Buffer.from("x".repeat(10000) + "Error configuring filters"));
			child.emit("close", 1, null);
		});
		return child as never;
	});
	try {
		await expect(renderClipLayout(new Uint8Array([1]), defaultClipLayout, { title: "T" }, AbortSignal.timeout(1000))).rejects.toThrow(/^render_failed$/);
		expect(diagnostic).toHaveBeenCalledWith("Clip render failed", expect.objectContaining({ code: 1, signal: null, stderr: expect.stringContaining("Error configuring filters") }));
		expect(diagnostic.mock.calls[0][1].stderr.length).toBeLessThanOrEqual(4096);
	} finally {
		spawn.mockRestore();
		diagnostic.mockRestore();
	}
});
it("bounds every image decoder when exporting several widgets and branding", async () => {
	const cp = (await import("node:child_process")).default;
	const spawn = jest.spyOn(cp, "spawn");
	const { createClipComposition } = await import("@lib/clipComposition");
	const layout = createClipComposition("desktop");
	for (const kind of ["title", "channel", "clipper"] as const) layout.layers.push({ id: kind, kind, label: kind, fontSize: 24, frame: { x: 0, y: 0.7, w: 0.5, h: 0.1 } });
	try {
		await renderClipLayout(new Uint8Array(await readFile("test/fixtures/clips/export-audio-untagged.mp4")), layout, { title: "Synthetic clip" }, AbortSignal.timeout(15000), { watermark: true });
		const args = spawn.mock.calls[0][1] as string[];
		const inputs = args.flatMap((arg, index) => (arg === "-i" ? [index] : []));
		expect(inputs).toHaveLength(5);
		expect(args.slice(0, inputs[0])).toEqual(expect.arrayContaining(["-colorspace", "bt709"]));
		expect(args.filter((value, index) => args[index - 1] === "-threads")).toEqual(["1", "1", "1", "1", "1", "1"]);
		for (const input of inputs.slice(1)) expect(args.slice(input - 2, input)).toEqual(["-threads", "1"]);
	} finally {
		spawn.mockRestore();
	}
}, 20000);
it("renders without writing source, output or widget media to server storage", async () => {
	const fs = (await import("node:fs/promises")).default;
	const bytes = new Uint8Array(await readFile("test/fixtures/clips/export-audio-untagged.mp4"));
	const write = jest.spyOn(fs, "writeFile"),
		mkdir = jest.spyOn(fs, "mkdtemp");
	const { createClipComposition } = await import("@lib/clipComposition");
	try {
		const result = await renderClipLayout(bytes, createClipComposition("desktop"), { title: "Storage-free" }, AbortSignal.timeout(15000), { watermark: true });
		expect(Buffer.from(result).subarray(4, 8).toString()).toBe("ftyp");
		expect(write).not.toHaveBeenCalled();
		expect(mkdir).not.toHaveBeenCalled();
	} finally {
		write.mockRestore();
		mkdir.mockRestore();
	}
}, 20000);
it("handles a broken input pipe and releases native render capacity", async () => {
	const cp = (await import("node:child_process")).default;
	const { EventEmitter } = await import("node:events");
	const { createClipComposition } = await import("@lib/clipComposition");
	const bytes = new Uint8Array(await readFile("test/fixtures/clips/export-audio-untagged.mp4"));
	const diagnostic = jest.spyOn(console, "error").mockImplementation(() => {});
	const spawn = jest.spyOn(cp, "spawn").mockImplementation(() => {
		const stdin = Object.assign(new EventEmitter(), {
			end: () => {
				queueMicrotask(() => {
					stdin.emit("error", new Error("EPIPE"));
					child.emit("close", 1);
				});
			},
		});
		const child = Object.assign(new EventEmitter(), { stdin, stdout: new EventEmitter(), stderr: new EventEmitter() });
		return child as never;
	});
	try {
		await expect(renderClipLayout(bytes, createClipComposition("desktop"), { title: "Pipe failed" }, AbortSignal.timeout(5000))).rejects.toThrow("render_failed");
	} finally {
		spawn.mockRestore();
		diagnostic.mockRestore();
	}
	await expect(renderClipLayout(bytes, createClipComposition("desktop"), { title: "Recovered" }, AbortSignal.timeout(15000))).resolves.toBeInstanceOf(Uint8Array);
}, 20000);
it("cancels an in-memory source remux before starting FFmpeg", async () => {
	const { Conversion } = await import("mediabunny");
	const cp = (await import("node:child_process")).default;
	const controller = new AbortController(),
		cancel = jest.fn().mockResolvedValue(undefined);
	const dir = await mkdtemp(join(tmpdir(), "clipify-remux-cancel-"));
	const file = join(dir, "source.mp4");
	execFileSync("ffmpeg", ["-v", "error", "-i", "test/fixtures/runner/presentation.mp4", "-c", "copy", "-y", file]);
	const remux = jest.spyOn(Conversion, "init").mockResolvedValue({
		isValid: true,
		discardedTracks: [],
		cancel,
		execute: async () => {
			controller.abort(new Error("Cancel remux"));
			throw new Error("Stopped");
		},
	} as never);
	const spawn = jest.spyOn(cp, "spawn");
	try {
		await expect(renderClipLayout(new Uint8Array(await readFile(file)), defaultClipLayout, { title: "Cancelled" }, controller.signal)).rejects.toThrow("Cancel remux");
		expect(cancel).toHaveBeenCalledTimes(1);
		expect(spawn).not.toHaveBeenCalled();
	} finally {
		remux.mockRestore();
		spawn.mockRestore();
		await rm(dir, { recursive: true, force: true });
	}
});

it("encodes a size preset from real media duration and returns a complete bounded MP4 with audio", async () => {
	const cp = (await import("node:child_process")).default;
	const spawn = jest.spyOn(cp, "spawn");
	const dir = await mkdtemp(join(tmpdir(), "clipify-preset-test-"));
	try {
		const source = join(dir, "source.mp4"),
			target = join(dir, "output.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "3", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", source]);
		const bytes = await renderClipLayout(new Uint8Array(await readFile(source)), defaultClipLayout, { title: "Preset" }, AbortSignal.timeout(30000), { preset: { id: "custom", maxSizeMB: 1 } });
		expect(bytes.byteLength).toBeLessThanOrEqual(1_000_000);
		const args = spawn.mock.calls[0][1] as string[];
		expect(args).toContain("-b:v");
		expect(args).not.toContain("-crf");
		await writeFile(target, bytes);
		const probe = JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-show_streams", "-of", "json", target], { encoding: "utf8" }));
		expect(probe.streams.find((s: any) => s.codec_type === "video")).toMatchObject({ codec_name: "h264", width: 720, height: 1280 });
		expect(probe.streams.find((s: any) => s.codec_type === "audio")).toMatchObject({ codec_name: "aac" });
	} finally {
		spawn.mockRestore();
		await rm(dir, { recursive: true, force: true });
	}
}, 45000);

it("opens on the first picture when the video starts late, and ends a layout without a video", async () => {
	const { createClipComposition } = await import("@lib/clipComposition");
	const dir = await mkdtemp(join(tmpdir(), "clipify-late-video-"));
	try {
		const source = join(dir, "source.mp4"),
			target = join(dir, "output.mp4");
		execFileSync("ffmpeg", ["-v", "error", "-itsoffset", "0.2", "-f", "lavfi", "-i", "color=c=white:s=320x180:r=60", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", source]);
		const bytes = new Uint8Array(await readFile(source));
		await writeFile(target, await renderClipLayout(bytes, createClipComposition("desktop"), { title: "Late" }, AbortSignal.timeout(15000)));
		const first = execFileSync("ffmpeg", ["-v", "error", "-i", target, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"]);
		expect(first[0]).toBeGreaterThan(200);
		const textOnly = { version: 2 as const, format: "desktop" as const, layers: [{ id: "title", kind: "title" as const, label: "Title", fontSize: 24, frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 } }] };
		await expect(renderClipLayout(bytes, textOnly, { title: "Text" }, AbortSignal.timeout(15000))).resolves.toBeInstanceOf(Uint8Array);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}, 40000);

it("renders 60 fps only where it is allowed and the clip has it", async () => {
	const { createClipComposition } = await import("@lib/clipComposition");
	const dir = await mkdtemp(join(tmpdir(), "clipify-frame-rate-"));
	const spawn = jest.spyOn((await import("node:child_process")).default, "spawn");
	try {
		const rates: Record<string, string> = {};
		for (const source of [30, 60]) {
			const file = join(dir, `source-${source}.mp4`);
			execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=size=320x180:rate=${source}`, "-t", "1", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-y", file]);
			const bytes = new Uint8Array(await readFile(file));
			for (const [name, context] of Object.entries({ free: { preset: { id: "discord" as const } }, pro: { preset: { id: "discord" as const }, maxFrameRate: 60 as const }, plain: { maxFrameRate: 60 as const } })) {
				const target = join(dir, `${name}-${source}.mp4`);
				await writeFile(target, await renderClipLayout(bytes, createClipComposition("desktop"), { title: "Rate" }, AbortSignal.timeout(15000), context));
				rates[`${name} ${source}`] = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=avg_frame_rate,nb_read_frames", "-of", "csv=p=0", target], { encoding: "utf8" }).trim();
			}
		}
		expect(rates).toEqual({ "free 30": "30/1,30", "pro 30": "30/1,30", "plain 30": "30/1,30", "free 60": "30/1,30", "pro 60": "60/1,60", "plain 60": "60/1,60" });
	} finally {
		spawn.mockRestore();
		await rm(dir, { recursive: true, force: true });
	}
}, 60000);
