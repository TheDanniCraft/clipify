"use client";
import { useEffect, useRef, type RefObject } from "react";
import { yearTiming } from "./timing";

const { start: START, length: LENGTH, flight: FLIGHT, glow: GLOW } = yearTiming;

/** Evenly scattered but repeatable, so a replay looks the same. */
const scatter = (index: number, salt: number) => (Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453) % 1;
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

/** A clip as it flies: a play symbol and its title. Drawn once, then only moved. */
function createTile(title: string, look: { accent: string; text: string; font: string }, isSmall: boolean, scale: number) {
	const tile = document.createElement("canvas");
	const context = tile.getContext("2d");
	if (!context) return tile;
	const [height, padding, most, letters] = isSmall ? [36, 12, 160, 14] : [44, 16, 240, 16];
	const font = `600 ${letters * scale}px ${look.font}`;
	const room = (most - padding * 2 - 24) * scale;
	context.font = font;
	let text = title;
	for (const signs = [...title].slice(0, 40); signs.length && context.measureText(text).width > room; signs.pop()) text = `${signs.join("").trimEnd()}…`;
	tile.width = Math.ceil(context.measureText(text).width + (padding * 2 + 24) * scale);
	tile.height = Math.ceil(height * scale);
	context.fillStyle = look.accent;
	context.beginPath();
	context.roundRect(0, 0, tile.width, tile.height, 8 * scale);
	context.fill();
	context.fillStyle = look.text;
	const left = padding * scale;
	const middle = tile.height / 2;
	context.beginPath();
	context.moveTo(left + 3 * scale, middle - 6 * scale);
	context.lineTo(left + 14 * scale, middle);
	context.lineTo(left + 3 * scale, middle + 6 * scale);
	context.fill();
	// Changing the size of a canvas resets its font.
	context.font = font;
	context.textBaseline = "middle";
	context.fillText(text, left + 24 * scale, middle);
	return tile;
}

/**
 * One clip for every day flies to its tile in the calendar and lights it up. All of them share one
 * canvas: as elements of their own, each would be a layer, which slow graphics chips can't keep up with.
 * `calendar` holds the tiles, marked with `data-day` and in the same order as the titles.
 */
export default function ClipFlight({ titles, calendar }: { titles: string[]; calendar: RefObject<HTMLDivElement | null> }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const element = canvas.current;
		const context = element?.getContext("2d");
		if (!element || !context || !calendar.current) return;
		const days = [...calendar.current.querySelectorAll<HTMLElement>("[data-day]")];
		const style = getComputedStyle(element);
		const look = { accent: style.getPropertyValue("--accent"), text: style.getPropertyValue("--accent-foreground"), font: style.fontFamily };
		const isSmall = window.innerWidth < 768;
		// Sharper than this is not visible in flight, but costs a lot.
		const sharpness = Math.min(1.5, window.devicePixelRatio);
		const gap = LENGTH / days.length;
		const tiles = new Map<number, HTMLCanvasElement>();
		let places: { x: number; y: number; size: number }[] = [];
		// Low windows show the card smaller.
		const zoom = Number(style.getPropertyValue("--fit")) || 1;
		const measure = () => {
			const box = element.getBoundingClientRect();
			element.width = Math.round(box.width * sharpness);
			element.height = Math.round(box.height * sharpness);
			places = days.map((day) => {
				const tile = day.getBoundingClientRect();
				return { x: (tile.left - box.left + tile.width / 2) * sharpness, y: (tile.top - box.top + tile.height / 2) * sharpness, size: tile.width * sharpness };
			});
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		let begin: number | undefined;
		let lit = 0;
		let frame = requestAnimationFrame(function draw(now) {
			begin ??= now;
			const time = now - begin - START;
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.globalAlpha = 1;
			context.clearRect(0, 0, element.width, element.height);
			while (lit < days.length && time >= FLIGHT + lit * gap) {
				tiles.delete(lit);
				days[lit++].dataset.lit = "true";
			}
			// Tiles that were just hit flash and settle.
			for (let index = lit - 1; index >= 0; index--) {
				const progress = (time - FLIGHT - index * gap) / GLOW;
				if (progress >= 1) break;
				const strength = progress < 0.35 ? progress / 0.35 : 1 - (progress - 0.35) / 0.65;
				const { x, y, size } = places[index];
				const side = size * (1 + 0.4 * strength);
				context.globalAlpha = strength * 0.7;
				context.fillStyle = look.accent;
				context.beginPath();
				context.roundRect(x - side / 2, y - side / 2, side, side, side * 0.15);
				context.fill();
			}
			for (let index = lit; index < days.length && time > index * gap; index++) {
				const progress = (time - index * gap) / FLIGHT;
				const rising = Math.min(1, progress / 0.3) ** 1.6;
				const diving = Math.max(0, (progress - 0.3) / 0.7) ** 1.6;
				const { x, y } = places[index];
				const isLate = x > element.width * 0.75;
				const far = ((scatter(index, 1) * (isLate ? 16 : 30) - (isLate ? 14 : 0)) / 100) * element.width;
				const below = ((30 + Math.abs(scatter(index, 2)) * 22) / 100) * window.innerHeight * sharpness;
				const turn = (scatter(index, 3) * 24 * Math.PI) / 180;
				let tile = tiles.get(index);
				if (!tile) tiles.set(index, (tile = createTile(titles[index], look, isSmall, sharpness * zoom)));
				const size = mix(mix(0.7, 1, rising), 0.16, diving);
				const angle = turn * mix(mix(1, 0.6, rising), 0, diving);
				context.setTransform(size * Math.cos(angle), size * Math.sin(angle), -size * Math.sin(angle), size * Math.cos(angle), x + far * mix(mix(1, 0.8, rising), 0, diving), y + below * mix(mix(1, 0.66, rising), 0, diving));
				context.globalAlpha = rising * Math.min(1, (1 - progress) / 0.04);
				context.drawImage(tile, -tile.width / 2, -tile.height / 2);
			}
			if (time < FLIGHT + LENGTH + GLOW) frame = requestAnimationFrame(draw);
			else context.clearRect(0, 0, element.width, element.height);
		});
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [titles, calendar]);
	return <canvas ref={canvas} aria-hidden='true' className='pointer-events-none absolute inset-0 z-10 size-full' />;
}
