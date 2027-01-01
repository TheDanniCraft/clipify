import { CSSProperties } from "react";
import { useVideoConfig } from "remotion";
/** Scenes are drawn on a 1080x1920 stage; each format places that stage differently. */
export type Fmt = "tall" | "feed" | "wide";
export const SIZES: Record<Fmt, [number, number]> = { tall: [1080, 1920], feed: [1080, 1350], wide: [1920, 1080] };
export const useFmt = (): Fmt => {
	const { width, height } = useVideoConfig();
	return width > height ? "wide" : height / width < 1.5 ? "feed" : "tall";
};
const place = (cx: number, cy: number, x: number, y: number, k: number): CSSProperties => ({ transformOrigin: `${cx}px ${cy}px`, transform: `translate(${x - cx}px, ${y - cy}px) scale(${k})` });
/** What TikTok, Shorts and Reels cover in a 9:16 post. Text and controls stay out of these margins; backgrounds may fill them. */
export const SAFE = { top: 288, right: 140, bottom: 422, left: 65 };
/** The 9:16 stage inside the safe zone: scenes and captions end at x 939 and y 1450. */
const safeStage = place(540, 835, 502, 882, 0.9);
export const stage = (f: Fmt, scene: string): CSSProperties => ({ position: "absolute", left: 0, top: 0, width: 1080, height: 1920, ...(f === "tall" ? safeStage : f === "feed" ? (scene === "cta" ? place(540, 760, 540, 675, 0.92) : scene === "hook" ? place(540, 845, 540, 675, 0.95) : place(540, 780, 540, 675, 0.92)) : scene === "cta" ? place(540, 760, 960, 540, 0.86) : place(540, 675, 1380, 540, 0.86)) });
