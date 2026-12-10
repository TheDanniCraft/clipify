"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePlayback } from "@/app/hooks/usePlayback";

/** One clip: the column it lands in, and when, in milliseconds. */
export type FallingClip = { column: number; at: number; isPeak: boolean };
const FALL = 420;
const FRAME = 1000 / 60;

/** The largest blocks that still let the fullest column fit. Busy columns get several blocks side by side. */
function blockSize(width: number, height: number, fullest: number) {
	for (let size = Math.min(width, 18); size > 1; size -= 0.25) if (Math.ceil(fullest / Math.floor(width / size)) * size <= height) return size;
	return 1;
}

/**
 * Every clip of the year as its own block, falling onto the pile of its week. They share one
 * canvas, so a year with thousands of clips shows all of them and still runs on slow computers.
 */
export default function ClipPile({ clips, columns, label }: { clips: FallingClip[]; columns: number; label: string }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const [box, setBox] = useState({ width: 0, height: 0 });
	useEffect(() => {
		if (!canvas.current) return;
		const observer = new ResizeObserver(
			([
				{
					contentRect: { width, height },
				},
			]) => setBox({ width, height }),
		);
		observer.observe(canvas.current);
		return () => observer.disconnect();
	}, []);
	const now = usePlayback(Math.ceil(((clips.at(-1)?.at ?? 0) + FALL) / FRAME), FRAME, 0) * FRAME;

	const blocks = useMemo(() => {
		const piles = Array.from({ length: columns }, () => 0);
		return clips.map((clip) => ({ ...clip, place: piles[clip.column]++ }));
	}, [clips, columns]);
	const size = useMemo(() => {
		const piles = Array.from({ length: columns }, () => 0);
		for (const clip of clips) piles[clip.column]++;
		return blockSize((box.width / columns) * 0.86, box.height, Math.max(...piles));
	}, [clips, columns, box]);

	useLayoutEffect(() => {
		const element = canvas.current;
		const context = element?.getContext("2d");
		if (!element || !context || !box.width) return;
		// Cards are scaled to low windows, so the picture needs the pixels it really covers.
		const scale = (element.getBoundingClientRect().width / box.width) * window.devicePixelRatio;
		const width = Math.round(box.width * scale);
		const height = Math.round(box.height * scale);
		if (element.width !== width || element.height !== height) {
			element.width = width;
			element.height = height;
		} else context.clearRect(0, 0, width, height);
		const style = getComputedStyle(element);
		const perRow = Math.max(1, Math.floor(((box.width / columns) * 0.86) / size));
		const gap = size > 3 ? Math.max(1, Math.round(size * 0.14 * scale)) : size * scale >= 3 ? 1 : 0;
		// Alone in its row, a block fills the width of the column.
		const cell = ((box.width / columns) * 0.86) / perRow;
		const sideways = Math.max(1, Math.floor(cell * scale) - gap);
		const upright = Math.max(1, Math.floor(size * scale) - gap);
		const draw = (isPeak: boolean) => {
			context.globalAlpha = isPeak ? 1 : 0.3;
			context.fillStyle = style.getPropertyValue(isPeak ? "--accent" : "--foreground");
			for (const block of blocks) {
				const progress = (now - (block.at - FALL)) / FALL;
				if (progress <= 0) break;
				if (block.isPeak !== isPeak) continue;
				const bottom = box.height - Math.floor(block.place / perRow) * size;
				const fallen = progress < 1 ? bottom * progress * progress : bottom;
				// Whole pixels keep neighbours apart.
				context.fillRect(Math.round(((block.column * box.width) / columns + (block.place % perRow) * cell) * scale), Math.round((fallen - size) * scale), sideways, upright);
			}
		};
		draw(false);
		draw(true);
	}, [blocks, box, columns, now, size]);
	return <canvas ref={canvas} role='img' aria-label={label} className='block size-full' />;
}
