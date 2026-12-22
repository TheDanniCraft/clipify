import { compositionGraph } from "../../src/server/clip-composition-graph";
import { test, expect } from "../bdd/support/user-tour";
import { seedCreatorLibrary } from "../support/creator-library";
import { createClipComposition } from "../../src/app/lib/clipComposition";
import { unzipSync, strFromU8 } from "fflate";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
test.use({ actionTimeout: 15000, navigationTimeout: 15000 });
for (const mode of ["audio", "audio_untagged"])
	test(`Browser exports preserve Desktop/Mobile widgets, Google fonts and audio without server video rendering (${mode})`, async ({ page, request, tourWorld }, info) => {
		test.setTimeout(90000);
		await page.setViewportSize({ width: mode === "audio" ? 1440 : 390, height: 950 });
		await page.addInitScript((theme) => localStorage.setItem("theme", theme), mode === "audio" ? "dark" : "light");
		const { creatorId, id } = await seedCreatorLibrary({ page, request, tourWorld });
		await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
		await tourWorld.fixture.pool.query(`UPDATE "twitchCache" SET value=jsonb_set(value::jsonb, '{testDownloadMode}', $2::jsonb)::text WHERE type='clip' AND key=$1`, [`clip:${creatorId}:${id}`, JSON.stringify(mode)]);
		const desktop = createClipComposition("desktop"),
			mobile = createClipComposition("mobile");
		for (const layout of [desktop, mobile]) {
			layout.watermark = false;
			layout.layers.push({ id: "title", kind: "title", label: "Clip info", fontSize: 32, frame: { x: 0, y: 0.7, w: 1, h: 0.2 } });
		}
		await tourWorld.fixture.pool.query("INSERT INTO user_content_states(user_id,content_key,state) VALUES($1,'clip-layout-template:v2:browser',$2)", [creatorId, JSON.stringify({ name: "Browser parity", composition: desktop, compositions: { desktop, mobile } })]);
		await tourWorld.fixture.pool.query("INSERT INTO user_content_states(user_id,content_key,state) VALUES($1,'creator-brand:v1',$2)", [creatorId, JSON.stringify({ revision: 1, brand: { fontFamily: "Laila", fontSource: "google", themeBackgroundColor: "#202020", themeTextColor: "#ffffff" } })]);
		const heavy: string[] = [];
		page.on("request", (r) => {
			if (new URL(r.url()).pathname === "/api/clips/export") heavy.push(r.url());
		});
		await page.goto(`${tourWorld.origin}/dashboard/clips`);
		const consentReload = page.waitForEvent("domcontentloaded");
		await page.getByRole("button", { name: "Reject optional", exact: true }).click();
		await consentReload;
		await page.getByRole("button", { name: "Select page", exact: true }).click();
		await page.getByRole("button", { name: "Export selected", exact: true }).click();
		const dialog = page.getByRole("dialog", { name: "Export clips", exact: true });
		for (const name of ["Desktop", "Mobile"]) {
			await dialog.getByRole("checkbox", { name, exact: true }).focus();
			await page.keyboard.press("Space");
		}
		await dialog.getByRole("button", { name: "Next", exact: true }).click();
		await dialog.getByRole("button", { name: /Export for/ }).click();
		await page.getByRole("option", { name: "Discord", exact: true }).click();
		const preset = mode === "audio" ? { id: "custom", maxSizeMB: 1 } : { id: "discord" };
		if (mode === "audio") {
			await dialog.getByRole("radio", { name: "Custom", exact: true }).click();
			const size = dialog.getByRole("textbox", { name: "Custom maximum size (MB)", exact: true });
			await size.fill("1");
			await size.press("Tab");
		}
		await expect(dialog.getByRole("radiogroup", { name: "Processing" })).toHaveCount(0);
		await expect(dialog.getByRole("button", { name: "Start export", exact: true })).toBeEnabled();
		await dialog.screenshot({ path: info.outputPath("export-settings.png") });
		const download = page.waitForEvent("download");
		await dialog.getByRole("button", { name: "Start export", exact: true }).click();
		const path = info.outputPath("browser.zip");
		await (await download).saveAs(path);
		const exports = page.getByRole("dialog", { name: "Clip exports", exact: true });
		await expect(exports.getByText("Layout: Browser parity", { exact: true })).toHaveCount(2);
		await expect(exports.getByText("Browser parity Desktop", { exact: true })).toHaveCount(0);
		await expect(exports.getByRole("img", { name: "Original", exact: true })).toBeVisible();
		for (const format of ["Original", "Desktop", "Mobile"]) {
			const icon = exports.getByRole("img", { name: format, exact: true });
			await expect(icon).toBeVisible();
			await expect(icon.locator("title")).toHaveText(format);
		}
		await exports.screenshot({ path: info.outputPath("export-format-icons.png") });
		expect(heavy).toHaveLength(0);
		const archive = unzipSync(await readFile(path));
		const items = Object.keys(archive).map((filename, index) => ({ filename, format: ["original", "desktop", "mobile"][index] }));
		expect(Object.keys(archive).every((name) => name.endsWith(".mp4"))).toBe(true);
		const original = items.find((item) => item.format === "original")!;
		expect(Buffer.from(archive[original.filename]).equals(await readFile(mode === "audio" ? "test/fixtures/clips/export-audio.mp4" : "test/fixtures/clips/export-audio-untagged.mp4"))).toBe(false);
		expect(items).toHaveLength(3);
		expect(items.map((item) => item.filename)).toEqual([expect.stringContaining("Original"), expect.stringContaining("Browser parity Desktop"), expect.stringContaining("Browser parity Mobile")]);
		for (const [index, item] of items.entries()) {
			const file = info.outputPath(`browser-${index}.mp4`);
			await writeFile(file, archive[item.filename]);
			const streams = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file], { encoding: "utf8" })).streams;
			expect(streams.some((s: any) => s.codec_type === "audio")).toBe(true);
			if (!index) expect(streams.find((s: any) => s.codec_type === "video")).toMatchObject({ width: 640, height: 360 });
			expect(archive[item.filename].byteLength).toBeLessThanOrEqual(mode === "audio" ? 1_000_000 : 20_000_000);
			if (index) {
				expect(archive[item.filename].byteLength).toBeLessThanOrEqual(mode === "audio" ? 1_000_000 : 20_000_000);
				expect(streams.find((s: any) => s.codec_type === "video")).toMatchObject(item.format === "desktop" ? { width: 1280, height: 720 } : { width: 720, height: 1280 });
				const recipeResponse = await page.request.post(`${tourWorld.origin}/api/clips/export/browser`, { headers: { origin: tourWorld.origin }, data: { creatorId, preset, outputs: [{ key: "native", label: "Native parity", templateId: "browser", format: item.format }], files: [{ clipId: id, outputKey: "native" }] } });
				expect(recipeResponse.status()).toBe(200);
				const recipe = (await recipeResponse.json()).clips[0].outputs[0];
				const graph = compositionGraph(recipe.layout, Object.fromEntries(Object.entries(recipe.assets).map(([key, value]) => [key, Buffer.from(String(value).split(",")[1], "base64")])));
				const inputs = [...graph.inputs];
				for (const [assetIndex, image] of graph.images.entries()) {
					const path = info.outputPath(`native-${index}-asset-${assetIndex}.png`);
					await writeFile(path, image);
					const token = `pipe:${assetIndex + 3}`;
					inputs[inputs.indexOf(token)] = path;
				}
				const nativeFile = info.outputPath(`native-${index}.mp4`);
				execFileSync("ffmpeg", [
					"-v",
					"error",
					"-threads",
					"1",
					...(mode === "audio_untagged" ? ["-colorspace", "bt709"] : []),
					"-i",
					mode === "audio" ? "test/fixtures/clips/export-audio.mp4" : "test/fixtures/clips/export-audio-untagged.mp4",
					...inputs,
					"-filter_complex_threads",
					"1",
					"-filter_complex",
					graph.filters.join(";"),
					"-map",
					`[${graph.output}]`,
					"-t",
					"0.3",
					"-an",
					"-c:v",
					"libx264",
					"-threads",
					"1",
					"-bf",
					"0",
					"-preset",
					"veryfast",
					"-crf",
					"23",
					"-pix_fmt",
					"yuv420p",
					"-r",
					"30",
					"-y",
					nativeFile,
				]);
				// Same picture: the structure is compared in brightness, because the score of a flat colour area jumps on rounding.
				const comparison = spawnSync("ffmpeg", ["-hide_banner", "-ss", "0.1", "-i", file, "-ss", "0.1", "-i", nativeFile, "-lavfi", "[0:v]scale=out_range=tv,format=yuv420p[browser];[1:v]scale=out_range=tv,format=yuv420p[native];[browser][native]ssim", "-frames:v", "1", "-f", "null", "-"], { encoding: "utf8" });
				expect(comparison.status).toBe(0);
				const similarity = Number(comparison.stderr.match(/SSIM Y:([\d.]+)/)?.[1]);
				expect(similarity).toBeGreaterThan(0.97);
				// Same colours as shown on screen: a wrong colour matrix scores about 12 here, a wrong value range about 5.
				const [shown, expected] = [file, nativeFile].map((path) => execFileSync("ffmpeg", ["-v", "error", "-ss", "0.1", "-i", path, "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"], { maxBuffer: 16 * 1024 * 1024 }));
				expect(shown.byteLength).toBe(expected.byteLength);
				expect(shown.reduce((sum, value, offset) => sum + Math.abs(value - expected[offset]), 0) / shown.byteLength).toBeLessThan(4);
			}
		}
		await page.screenshot({ path: info.outputPath("browser-completed.png"), fullPage: true });
	});
test("Unsupported browsers show a recoverable local-support state without server processing", async ({ page, request, tourWorld }, info) => {
	await page.setViewportSize({ width: 390, height: 950 });
	await page.addInitScript(() => Object.defineProperty(window, "Worker", { value: undefined, writable: true }));
	const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
	await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
	await page.goto(`${tourWorld.origin}/dashboard/clips`);
	const consentReload = page.waitForEvent("domcontentloaded");
	await page.getByRole("button", { name: "Reject optional", exact: true }).click();
	await consentReload;
	await page.getByRole("button", { name: "Select page", exact: true }).click();
	await page.getByRole("button", { name: "Export selected", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Export clips", exact: true });
	await dialog.getByRole("button", { name: "Next", exact: true }).click();
	await dialog.getByRole("button", { name: /Export for/ }).click();
	await page.getByRole("option", { name: "Discord", exact: true }).click();
	await expect(dialog.getByRole("heading", { name: "Video conversion is not supported in this browser" })).toBeVisible();
	await expect(dialog.getByRole("button", { name: "Start export", exact: true })).toBeDisabled();
	await dialog.getByRole("button", { name: "Check again" }).click();
	await expect(dialog.getByRole("heading", { name: "Video conversion is not supported in this browser" })).toBeVisible();
	await dialog.screenshot({ path: info.outputPath("unsupported-conversion.png") });
	await dialog.getByRole("button", { name: /Export for/ }).click();
	await page.getByRole("option", { name: "General", exact: true }).click();
	const pending = page.waitForEvent("download");
	await dialog.getByRole("button", { name: "Start export", exact: true }).click();
	const download = await pending;
	expect(download.suggestedFilename()).toMatch(/\.mp4$/);
	expect((await readFile((await download.path())!)).subarray(4, 8).toString()).toBe("ftyp");
	await download.delete();
});

test("Large browser exports write one disk-backed ZIP without dropping files", async ({ page, request, tourWorld }, info) => {
	test.setTimeout(90000);
	// Exercise the package boundary with real controls/downloads; codec parity has separate real-encoding cases.
	await page.addInitScript(() => {
		const NativeWorker = Worker;
		window.Worker = class extends NativeWorker {
			postMessage(data: unknown, options?: StructuredSerializeOptions | Transferable[]) {
				const message = data as { type: string; bytes: ArrayBuffer };
				if (message.type !== "render") {
					if (Array.isArray(options)) super.postMessage(data, options);
					else super.postMessage(data, options);
					return;
				}
				const original = new Uint8Array(message.bytes),
					bytes = new Uint8Array(31 * 1024 * 1024);
				bytes.set(original);
				new DataView(bytes.buffer).setUint32(original.length, bytes.length - original.length);
				bytes.set([102, 114, 101, 101], original.length + 4);
				setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: { type: "result", bytes: bytes.buffer } })), 0);
			}
		};
	});
	const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
	await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
	const desktop = createClipComposition("desktop"),
		mobile = createClipComposition("mobile");
	for (let i = 1; i <= 3; i++) await tourWorld.fixture.pool.query("INSERT INTO user_content_states(user_id,content_key,state) VALUES($1,$2,$3)", [creatorId, `clip-layout-template:v2:parts${i}`, JSON.stringify({ name: `Package ${i}`, composition: desktop, compositions: { desktop, mobile } })]);
	await page.goto(`${tourWorld.origin}/dashboard/clips`);
	const consentReload = page.waitForEvent("domcontentloaded");
	await page.getByRole("button", { name: "Reject optional", exact: true }).click();
	await consentReload;
	await page.getByRole("button", { name: "Select page", exact: true }).click();
	await page.getByRole("button", { name: "Export selected", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Export clips", exact: true });
	for (const name of ["Desktop", "Mobile"]) {
		await dialog.getByRole("checkbox", { name, exact: true }).focus();
		await page.keyboard.press("Space");
	}
	const picker = page.locator('[data-slot="autocomplete-popover"]');
	for (const name of ["Package 1", "Package 2", "Package 3"]) {
		if (!(await picker.isVisible())) await dialog.locator('[data-slot="autocomplete-trigger"]').click({ timeout: 5000 });
		const option = picker.getByRole("option", { name, exact: true });
		await expect(option).toBeVisible();
		if ((await option.getAttribute("aria-selected")) !== "true") await option.click();
	}
	if (await picker.isVisible()) await page.keyboard.press("Escape");
	await expect(dialog.getByRole("status", { name: "Export file count" })).toHaveText("7 video files");
	const downloads: import("@playwright/test").Download[] = [];
	page.on("download", (download) => downloads.push(download));
	await dialog.getByRole("button", { name: "Next", exact: true }).click();
	await dialog.getByRole("button", { name: "Start export", exact: true }).click();
	await expect.poll(() => downloads.length, { timeout: 45000 }).toBe(1);
	const names: string[] = [];
	for (const [i, download] of downloads.entries()) {
		expect(download.suggestedFilename()).toMatch(/^clipify-export-.*Z\.zip$/);
		const path = info.outputPath(`part-${i}.zip`);
		await download.saveAs(path);
		const archive = unzipSync(await readFile(path));
		names.push(...Object.keys(archive).filter((name) => name.endsWith(".mp4")));
		await (await import("node:fs/promises")).unlink(path);
	}
	expect(names).toHaveLength(7);
	expect(new Set(names).size).toBe(7);
	await expect(page.getByRole("button", { name: "Download ZIP", exact: true })).toBeVisible();
	await page.getByRole("dialog", { name: "Clip exports", exact: true }).screenshot({ path: info.outputPath("completed-archive.png") });
});
for (const removed of ["cached", "provider"])
	test(`Partial browser exports retain metadata and skip removed clips (${removed})`, async ({ page, request, tourWorld }, info) => {
		const { creatorId, id } = await seedCreatorLibrary({ page, request, tourWorld });
		await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
		const row = (await tourWorld.fixture.pool.query('SELECT value FROM "twitchCache" WHERE key=$1', [`clip:${creatorId}:${id}`])).rows[0];
		const stored = JSON.parse(row.value),
			missing = `LibrarySort00_${creatorId.slice("e2e-creator-".length)}`;
		await tourWorld.fixture.pool.query('INSERT INTO "twitchCache"(type,key,value) VALUES($1,$2,$3)', ["clip", `clip:${creatorId}:${missing}`, JSON.stringify({ ...stored, clip: { ...stored.clip, id: missing, title: "Removed" }, ...(removed === "provider" ? { testDownloadMode: "deleted" } : {}) })]);
		await page.goto(`${tourWorld.origin}/dashboard/clips`);
		const consentReload = page.waitForEvent("domcontentloaded");
		await page.getByRole("button", { name: "Reject optional", exact: true }).click();
		await consentReload;
		await page.getByRole("button", { name: "Select page", exact: true }).click();
		await page.getByRole("button", { name: "Export selected", exact: true }).click();
		if (removed === "cached") await tourWorld.fixture.pool.query(`UPDATE "twitchCache" SET value=jsonb_set(value::jsonb,'{unavailable}','true')::text WHERE key=$1`, [`clip:${creatorId}:${missing}`]);
		const download = page.waitForEvent("download");
		await page.getByRole("button", { name: "Next", exact: true }).click();
		const preparedReply = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/clips/export/browser" && response.ok());
		await page.getByRole("button", { name: "Start export", exact: true }).click();
		const prepared = (await (await preparedReply).json()).clips;
		expect(prepared.find((clip: any) => clip.id === id)).toMatchObject({ views: 42, duration: 12, categoryId: "123", broadcasterName: "Browser creator" });
		const path = info.outputPath("partial.zip");
		await (await download).saveAs(path);
		const archive = unzipSync(await readFile(path));
		const names = Object.keys(archive);
		expect(names).toHaveLength(1);
		expect(names[0]).toContain(id);
		expect(names.every((name) => name.endsWith(".mp4"))).toBe(true);
		expect(names.some((name) => name.includes(missing))).toBe(false);
		expect(strFromU8(archive[names[0]].slice(4, 8))).toBe("ftyp");
		const modal = page.getByRole("dialog", { name: "Clip exports", exact: true });
		await expect(modal.getByText("Clip unavailable", { exact: true })).toBeVisible();
		await expect(modal.getByRole("button", { name: "Retry failed files", exact: true })).toHaveCount(0);
		await modal.screenshot({ path: info.outputPath("partial-result.png") });
	});

for (const format of ["original", "desktop", "mobile"] as const)
	test(`Single ${format} output downloads a playable MP4 and prevents outgoing dragging`, async ({ page, request, tourWorld }, info) => {
		test.setTimeout(90000);
		await page.setViewportSize({ width: format === "mobile" ? 390 : 1440, height: 950 });
		await page.addInitScript((theme) => localStorage.setItem("theme", theme), format === "mobile" ? "light" : "dark");
		const { creatorId, id } = await seedCreatorLibrary({ page, request, tourWorld });
		await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
		await tourWorld.fixture.pool.query(`UPDATE "twitchCache" SET value=jsonb_set(value::jsonb,'{testDownloadMode}','"audio"'::jsonb)::text WHERE key=$1`, [`clip:${creatorId}:${id}`]);
		const desktop = createClipComposition("desktop"),
			mobile = createClipComposition("mobile");
		await tourWorld.fixture.pool.query("INSERT INTO user_content_states(user_id,content_key,state) VALUES($1,'clip-layout-template:v2:single',$2)", [creatorId, JSON.stringify({ name: "Single video", composition: desktop, compositions: { desktop, mobile } })]);
		await page.goto(`${tourWorld.origin}/dashboard/clips`);
		const reload = page.waitForEvent("domcontentloaded");
		await page.getByRole("button", { name: "Reject optional", exact: true }).click();
		await reload;
		await page.getByRole("button", { name: "Select page", exact: true }).click();
		await page.getByRole("button", { name: "Export selected", exact: true }).click();
		const settings = page.getByRole("dialog", { name: "Export clips", exact: true });
		if (format !== "original") {
			await settings.getByRole("checkbox", { name: "Original", exact: true }).focus();
			await page.keyboard.press("Space");
			await settings.getByRole("checkbox", { name: format === "desktop" ? "Desktop" : "Mobile", exact: true }).focus();
			await page.keyboard.press("Space");
		}
		await settings.getByRole("button", { name: "Next", exact: true }).click();
		const pending = page.waitForEvent("download");
		await settings.getByRole("button", { name: "Start export", exact: true }).click();
		const download = await pending;
		expect(download.suggestedFilename()).toMatch(/\.mp4$/);
		const file = info.outputPath("single.mp4");
		await download.saveAs(file);
		const bytes = await readFile(file);
		expect(bytes.subarray(4, 8).toString()).toBe("ftyp");
		const modal = page.getByRole("dialog", { name: "Clip exports", exact: true }),
			video = modal.getByLabel("Exported video", { exact: true });
		await expect(video).toBeVisible();
		await expect(video).toHaveAttribute("draggable", "false");
		await expect.poll(() => video.evaluate((el) => (el as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);
		const streams = JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-show_streams", "-of", "json", file], { encoding: "utf8" })).streams;
		expect(streams.some((s: any) => s.codec_type === "audio")).toBe(true);
		if (format !== "original") expect(streams.find((s: any) => s.codec_type === "video")).toMatchObject(format === "desktop" ? { width: 1280, height: 720 } : { width: 720, height: 1280 });
		await video.evaluate(async (element) => {
			const player = element as HTMLVideoElement;
			player.muted = true;
			await player.play();
		});
		await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
		await expect(modal.getByText(/Drag the video/)).toHaveCount(0);
		await page.evaluate(() =>
			window.addEventListener("dragstart", (event) => {
				(window as any).outgoingDrag = !event.defaultPrevented;
			}),
		);
		await video.dragTo(modal.getByRole("heading", { name: "Clip exports", exact: true }));
		expect(await page.evaluate(() => (window as any).outgoingDrag)).not.toBe(true);
		await expect(modal.getByRole("button", { name: "Download MP4", exact: true })).toBeVisible();
		await video.evaluate((element) => (element as HTMLVideoElement).pause());
		await modal.screenshot({ path: info.outputPath("single-video.png") });
	});

for (const plan of ["free", "pro"] as const)
	test(`A 60 fps clip exports with the frame rate of the ${plan} plan`, async ({ page, request, tourWorld }, info) => {
		test.setTimeout(90000);
		const { creatorId, id } = await seedCreatorLibrary({ page, request, tourWorld });
		await tourWorld.fixture.pool.query("UPDATE users SET plan=$2 WHERE id=$1", [creatorId, plan]);
		await tourWorld.fixture.pool.query("UPDATE auth.account SET scope='channel:manage:clips' WHERE account_id=$1", [creatorId]);
		await tourWorld.fixture.pool.query(`UPDATE "twitchCache" SET value=jsonb_set(value::jsonb,'{testDownloadMode}','"smooth"'::jsonb)::text WHERE key=$1`, [`clip:${creatorId}:${id}`]);
		const desktop = createClipComposition("desktop"),
			mobile = createClipComposition("mobile");
		await tourWorld.fixture.pool.query("INSERT INTO user_content_states(user_id,content_key,state) VALUES($1,'clip-layout-template:v2:smooth',$2)", [creatorId, JSON.stringify({ name: "Smooth", composition: desktop, compositions: { desktop, mobile } })]);
		await page.goto(`${tourWorld.origin}/dashboard/clips`);
		const reload = page.waitForEvent("domcontentloaded");
		await page.getByRole("button", { name: "Reject optional", exact: true }).click();
		await reload;
		await page.getByRole("button", { name: "Select page", exact: true }).click();
		await page.getByRole("button", { name: "Export selected", exact: true }).click();
		const settings = page.getByRole("dialog", { name: "Export clips", exact: true });
		for (const name of ["Original", "Desktop"]) {
			await settings.getByRole("checkbox", { name, exact: true }).focus();
			await page.keyboard.press("Space");
		}
		await settings.getByRole("button", { name: "Next", exact: true }).click();
		const pending = page.waitForEvent("download");
		await settings.getByRole("button", { name: "Start export", exact: true }).click();
		const file = info.outputPath("smooth.mp4");
		await (await pending).saveAs(file);
		const frames = Number(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file], { encoding: "utf8" }));
		expect(Math.abs(frames - (plan === "pro" ? 60 : 30))).toBeLessThanOrEqual(1);
	});
