import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CLASSIC_THEME, GIFT_THEMES, isGiftTheme, themeById } from "@lib/giftThemes";

const color = /^(#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})|var\(--color-brand-\d+\))$/;
const shape = /^[MmLlHhVvCcSsQqTtAaZz\d\s.,+-]+$/;

describe("gift themes", () => {
	it("keeps the ids that gifts already remember", () => {
		expect(GIFT_THEMES.map(({ id }) => id)).toEqual(["classic", "christmas", "christmas-fireplace", "new-year", "new-year-party", "new-year-sunrise", "valentine"]);
	});

	it.each(GIFT_THEMES.map((theme) => [theme.id, theme] as const))("has everything it needs: %s", (_, { colors, shapes, words, background }) => {
		const { isGroundLight: _isLight, accent, ...paints } = colors;
		for (const paint of [...Object.values(paints).flat(), ...(accent ? [accent] : [])]) expect(paint).toMatch(color);
		expect([colors.paper.length, colors.card.length, colors.edge.length]).toEqual([2, 3, 3]);
		for (const line of [shapes.print, shapes.twinkle, ...(shapes.confetti ? [shapes.confetti] : [])]) expect(line).toMatch(shape);
		expect(words.present && words.title && words.text && words.example).toBeTruthy();
		const file = path.join(process.cwd(), "public", background);
		expect(existsSync(file)).toBe(true);
		const drawing = readFileSync(file, "utf8");
		expect(drawing).toMatch(/^<svg [^>]*width="100%" height="100%"/);
		// Pictures stand still for people who don't want movement, and small ones do too.
		expect(drawing).toContain("prefers-reduced-motion:reduce");
		expect(drawing).toContain("max-height:100px");
		expect(drawing).not.toMatch(/<script|https?:\/\/(?!www\.w3\.org)/);
		expect(drawing.length).toBeLessThan(30_000);
	});

	it.each(GIFT_THEMES.map(({ id, background }) => [id, background]))("moves the parts of the latest drawing: %s", (id, background) => {
		const scene = JSON.parse(readFileSync(path.join(process.cwd(), "src/app/components/gift/scenes", `${id}.json`), "utf8"));
		// After changing a drawing, run `node scripts/gift-scenes.mjs`.
		expect(scene.drawing).toBe(
			createHash("sha256")
				.update(readFileSync(path.join(process.cwd(), "public", background)))
				.digest("hex"),
		);
		expect(scene.moves.length).toBeGreaterThan(0);
	});

	it("finds a theme by its id, or takes the classic one", () => {
		expect(themeById("christmas-fireplace").name).toBe("Fireplace");
		expect(themeById("gone")).toBe(CLASSIC_THEME);
		expect(isGiftTheme("valentine")).toBe(true);
		for (const other of ["gone", "", null, 7]) expect(isGiftTheme(other)).toBe(false);
	});
});
