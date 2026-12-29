/**
 * Splits the drawings of the gift themes into still pictures and moving parts, so browsers only move small pictures instead
 * of drawing the whole scene again for every frame. Run `node scripts/gift-scenes.mjs` after changing a drawing.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const drawings = new URL("../public/gifts/", import.meta.url);
const scenes = new URL("../src/app/components/gift/scenes/", import.meta.url);

/** Runs in the browser, where the drawing is shown at its own size. */
function split([width, height]) {
	const round = (value, digits = 2) => Number(value.toFixed(digits));
	const root = document.querySelector("svg");
	const scene = root.querySelector(":scope > svg");
	const style = root.querySelector("style");
	const rules = [...style.sheet.cssRules];
	const frames = Object.fromEntries(rules.filter((rule) => rule instanceof CSSKeyframesRule).map((rule) => [rule.name, rule]));
	const isMoving = (element) => getComputedStyle(element).animationName !== "none";
	const moving = [...root.querySelectorAll("*")].filter(isMoving);
	const motion = new Map(moving.map((element) => [element, { ...pick(getComputedStyle(element)), frames: frames[getComputedStyle(element).animationName] }]));
	function pick({ animationName, animationDuration, animationDelay, animationTimingFunction, transformOrigin, transformBox, opacity }) {
		return { animationName, duration: parseFloat(animationDuration), delay: parseFloat(animationDelay), easing: animationTimingFunction, origin: transformOrigin.split(" ").map(parseFloat), transformBox, opacity };
	}
	style.sheet.insertRule("*{animation:none!important}", style.sheet.cssRules.length);
	for (const element of moving) motion.get(element).opacity = Number(getComputedStyle(element).opacity);

	const images = [];
	const moves = [];
	const indexOf = (list, value) => {
		const found = list.findIndex((other) => JSON.stringify(other) === JSON.stringify(value));
		return found < 0 ? list.push(value) - 1 : found;
	};
	const definitions = (code) => {
		const ids = new Set();
		const collect = (text) => {
			for (const [, id] of text.matchAll(/(?:url\(#|href="#)([\w-]+)/g)) {
				if (ids.has(id)) continue;
				ids.add(id);
				collect(root.querySelector(`[id="${id}"]`).outerHTML);
			}
		};
		collect(code);
		return ids.size ? `<defs>${[...ids].map((id) => root.querySelector(`[id="${id}"]`).outerHTML).join("")}</defs>` : "";
	};
	const clean = (code) => code.replaceAll(' xmlns="http://www.w3.org/2000/svg"', "").replace(/>\s+</g, "><");
	const saveImage = (viewBox, content) => {
		const code = clean(content);
		return indexOf(images, `<svg xmlns="http://www.w3.org/2000/svg" ${viewBox}>${clean(definitions(code))}${code}</svg>`);
	};
	/** The look an element gets from the groups around it. */
	const inherited = (element) => {
		const look = {};
		for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) for (const { name, value } of parent.attributes) if (/^(fill|stroke|opacity|font)/.test(name)) look[name] ??= value;
		return Object.entries(look)
			.map(([name, value]) => ` ${name}="${value}"`)
			.join("");
	};
	const strokeOf = (element) => Math.max(0, ...[element, ...element.querySelectorAll("*")].map((child) => (getComputedStyle(child).stroke === "none" ? 0 : parseFloat(getComputedStyle(child).strokeWidth))));
	const copyWithout = (element, removed) => {
		const copy = element.cloneNode(true);
		const originals = [element, ...element.querySelectorAll("*")];
		[copy, ...copy.querySelectorAll("*")].forEach((child, index) => {
			const original = originals[index];
			if (removed.has(original)) return child.remove();
			for (const name of ["x", "cx", "y", "cy"]) if (child.getAttribute(name)?.endsWith("%")) child.setAttribute(name, original[name].baseVal.value);
		});
		for (const name of ["class", "style"]) copy.removeAttribute(name);
		return copy;
	};

	function moveOf(element, box, isFalling) {
		const { frames: rule, easing, opacity } = motion.get(element);
		const steps = [...rule.cssRules].flatMap((frame) => frame.keyText.split(",").map((key) => ({ offset: parseFloat(key) / 100, opacity: frame.style.opacity, transform: frame.style.transform }))).sort((a, b) => a.offset - b.offset);
		for (const [offset, add] of [
			[0, "unshift"],
			[1, "push"],
		])
			if (!steps.some((step) => step.offset === offset)) steps[add]({ offset, opacity: steps.some((step) => step.opacity) ? String(opacity) : "", transform: steps.some((step) => step.transform) ? "none" : "" });
		const relative = (value, size) => (value.endsWith("px") ? `${round((parseFloat(value) / size) * 100)}%` : value);
		return steps.map((step) => ({
			offset: step.offset,
			easing,
			...(step.opacity ? { opacity: Number(step.opacity) } : {}),
			...(step.transform ? { transform: isFalling ? step.transform.replace("100vh", "100%") : step.transform.replace(/translate(X?)\(([^,)]+)(?:, ([^)]+))?\)/g, (_, x, left, top) => `translate${x}(${relative(left, box.width)}${top ? `, ${relative(top, box.height)}` : ""})`) } : {}),
		}));
	}

	/** One moving part. Places are in parts of a hundred of the area it lies in, `[left, top, width, height]`. */
	function partOf(element, area) {
		const { duration, delay, origin, transformBox, opacity } = motion.get(element);
		const inner = [...element.querySelectorAll("*")].filter((child) => motion.has(child));
		const still = copyWithout(element, new Set(inner));
		const isFalling = !scene.contains(element);
		const plain = element.getBBox();
		const space = strokeOf(element) + 1;
		const box = { x: plain.x - space, y: plain.y - space, width: plain.width + 2 * space, height: plain.height + 2 * space };
		const move = indexOf(moves, moveOf(element, box, isFalling));
		const hasOpacity = moves[move].some((step) => step.opacity !== undefined);
		if (hasOpacity) still.removeAttribute("opacity");
		const image = saveImage(`viewBox="${[box.x, box.y, box.width, box.height].map((value) => round(value)).join(" ")}"`, `<g${inherited(element)}>${still.outerHTML}</g>`);
		const part = { image, move, duration: Math.round(duration * 1000), delay: Math.round(delay * 1000), ...(hasOpacity && opacity < 1 ? { opacity } : {}), ...(element.classList.contains("m") ? { isExtra: true } : {}), ...(element.classList.contains("x") ? { isDense: true } : {}) };
		if (isFalling) {
			// It hangs on a place along the top or the bottom, given by itself or by the drawing around it.
			const isDot = element.hasAttribute("cx");
			const anchor = isDot ? element : element.parentElement;
			const [left, top] = (isDot ? ["cx", "cy"] : ["x", "y"]).map((name) => anchor.getAttribute(name));
			const isFromBottom = top === "100%";
			const [x, y] = isDot ? [(parseFloat(left) / 100) * width, isFromBottom ? height : 0] : [0, 0];
			return { ...part, falls: { left, isFromBottom, box: [box.x - x, box.y - y, box.width, box.height].map((value) => round(value)) } };
		}
		const { a, b, c, d, e, f } = area.matrix.inverse().multiply(element.parentElement.getScreenCTM());
		const scale = Math.hypot(a, b);
		const place = [((a * box.x + c * box.y + e) / area.width) * 100, ((b * box.x + d * box.y + f) / area.height) * 100, ((box.width * scale) / area.width) * 100, ((box.height * scale) / area.height) * 100].map((value) => round(value, 3));
		const turn = [a, b, c, d].map((value) => round(value / scale, 4));
		const from = transformBox === "fill-box" ? [plain.x + origin[0], plain.y + origin[1]] : origin;
		return { ...part, place, origin: [((from[0] - box.x) / box.width) * 100, ((from[1] - box.y) / box.height) * 100].map((value) => round(value)), ...(turn.join() === "1,0,0,1" ? {} : { turn }), ...(inner.length ? { parts: inner.map((child) => partOf(child, { matrix: element.getScreenCTM().translate(box.x, box.y), width: box.width, height: box.height })) } : {}) };
	}

	// Everything in the order it is painted. A still thing only needs a new picture when a moving part lies below it.
	const items = [];
	const walk = (element) => {
		if (["defs", "style"].includes(element.tagName)) return;
		if (motion.has(element)) return items.push({ element, isMoving: true });
		if (element.children.length && [...element.querySelectorAll("*")].some((child) => motion.has(child))) return [...element.children].forEach(walk);
		items.push({ element, isMoving: false });
	};
	[...root.children].forEach(walk);
	const windowOf = (element) => {
		const frame = element.parentElement.closest("svg");
		return frame === root || frame === scene || getComputedStyle(frame).overflow === "visible" ? null : frame;
	};
	const reach = ({ element, isMoving: moves }) => {
		const box = (windowOf(element) ?? element).getBoundingClientRect();
		if (!moves || windowOf(element)) return box;
		if (!scene.contains(element)) return { left: box.left - 40, right: box.right + 40, top: -Infinity, bottom: Infinity };
		const text = motion.get(element).frames.cssText;
		const [x, y] = text.includes("translateX") ? [1300, 0] : text.includes("translate") ? [40, 90] : text.includes("transform") ? [box.width * 0.15 + 3, box.height * 0.15 + 3] : [0, 0];
		return { left: box.left - x, right: box.right + x, top: box.top - y, bottom: box.bottom + y };
	};
	const touches = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
	items.forEach((item, index) => {
		item.reach = reach(item);
		item.level = Math.max(
			0,
			...items
				.slice(0, index)
				.filter((other) => touches(item.reach, other.reach))
				.map((other) => other.level + (other.isMoving && !item.isMoving ? 1 : 0)),
		);
	});

	const layers = [];
	const area = { matrix: scene.getScreenCTM().translate(0, -300), width: 1200, height: 600 };
	for (let level = 0; level <= Math.max(...items.map((item) => item.level)); level++) {
		const stills = items.filter((item) => item.level === level && !item.isMoving);
		if (stills.length) {
			const kept = new Set(stills.map(({ element }) => element));
			const removed = new Set(items.map(({ element }) => element).filter((element) => !kept.has(element)));
			for (const element of root.querySelectorAll(":scope > defs, svg > defs, style")) removed.add(element);
			const copy = root.cloneNode(true);
			const originals = [...root.querySelectorAll("*")];
			[...copy.querySelectorAll("*")].forEach((child, index) => removed.has(originals[index]) && child.remove());
			for (let empty; (empty = [...copy.querySelectorAll("g:empty, svg:empty")]).length;) empty.forEach((group) => group.remove());
			const small = copy.innerHTML.includes('class="l"') ? "<style>@media (max-height:100px){.l{display:none}}</style>" : "";
			layers.push({ image: saveImage('width="100%" height="100%"', small + copy.innerHTML) });
		}
		const parts = items.filter((item) => item.level === level && item.isMoving);
		for (const { element } of parts) {
			const frame = windowOf(element);
			if (!frame) {
				layers.push(partOf(element, area));
				continue;
			}
			const view = frame.viewBox.baseVal;
			const matrix = frame.getScreenCTM().translate(view.x, view.y);
			const { e, f } = area.matrix.inverse().multiply(matrix);
			const place = [(e / 1200) * 100, (f / 600) * 100, (view.width / 1200) * 100, (view.height / 600) * 100].map((value) => round(value, 3));
			const last = layers.at(-1);
			const group = last?.window && last.place.join() === place.join() ? last : { window: true, place, parts: [] };
			if (group !== last) layers.push(group);
			group.parts.push(partOf(element, { matrix, width: view.width, height: view.height }));
		}
	}
	return { images, moves, layers };
}

const browser = await chromium.launch();
await Promise.all(
	readdirSync(drawings).map(async (file) => {
		const drawing = readFileSync(new URL(file, drawings), "utf8");
		const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
		await page.setContent(`<body style="margin:0"><div style="width:1200px;height:600px">${drawing}</div>`);
		const scene = await page.evaluate(split, [1200, 600]);
		// The test compares this with the drawing, so nobody forgets to run the script.
		const code = JSON.stringify({ drawing: createHash("sha256").update(drawing).digest("hex"), ...scene });
		writeFileSync(new URL(file.replace(".svg", ".json"), scenes), `${code}\n`);
		const count = (parts) => parts.reduce((sum, part) => sum + (part.move === undefined ? 0 : 1) + count(part.parts ?? []), 0);
		console.log(`${file}: ${scene.layers.filter((layer) => layer.move === undefined && !layer.window).length} still pictures, ${count(scene.layers)} moving parts, ${scene.images.length} images, ${Math.round(code.length / 1000)} kB`);
	}),
);
await browser.close();
