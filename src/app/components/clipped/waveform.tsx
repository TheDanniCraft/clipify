"use client";
import { useLayoutEffect, useRef } from "react";

export type WaveLine = { height: number; isPeak: boolean; at: number };
/** Springs a little over its final height, like a level meter. */
const spring = (time: number) => 1 + 2.7 * (time - 1) ** 3 + 1.7 * (time - 1) ** 2;

/**
 * The lines of the track that are in view. They are drawn on whole pixels, so neighbours never
 * run into each other. `offset` and `pitch` are in layout pixels.
 */
export default function Waveform({ lines, played, settle, offset, pitch, width }: { lines: WaveLine[]; played: number; settle: number; offset: number; pitch: number; width: number }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const element = canvas.current;
		const context = element?.getContext("2d");
		if (!element || !context || !width) return;
		const box = element.getBoundingClientRect();
		// The box is measured after the card was scaled to the window, the layout before.
		const scale = (box.width / width) * window.devicePixelRatio;
		element.width = Math.round(width * scale);
		element.height = Math.round(box.height * window.devicePixelRatio);
		const style = getComputedStyle(element);
		const thickness = Math.max(1, Math.round(Math.min(14, pitch * 0.6) * scale));
		for (let index = Math.max(0, Math.floor(offset / pitch)); index < lines.length; index++) {
			const x = Math.round((index * pitch + pitch / 2 - offset) * scale - thickness / 2);
			if (x > element.width) break;
			const line = lines[index];
			const isPlayed = line.at <= played;
			const rise = isPlayed ? line.height * spring(Math.min(1, (played - line.at) / settle)) : 0;
			const height = Math.max(thickness, Math.round(rise * element.height));
			context.globalAlpha = isPlayed ? 1 : 0.25;
			context.fillStyle = style.getPropertyValue(isPlayed && !line.isPeak ? "--accent" : "--foreground");
			context.beginPath();
			context.roundRect(x, Math.round((element.height - height) / 2), thickness, height, thickness / 2);
			context.fill();
		}
	}, [lines, played, settle, offset, pitch, width]);
	return <canvas ref={canvas} className='size-full' aria-hidden='true' />;
}
