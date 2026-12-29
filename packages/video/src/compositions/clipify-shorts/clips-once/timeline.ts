import words from "./words.json";
import { FPS, s } from "../shared/lib";
export { FPS, s };
/** Narration start times in seconds: the single source of truth for timing. */
export const VO = { hook: 0.2, clip: 2.3, buried: 5.6, brb: 8.5, intro: 12.35, s1: 18.7, s2: 20.6, s3: 23.8, live: 26.7, more: 31.2, cta: 36.7 } as const;
export type VoId = keyof typeof VO;
/** Global frame at which the nth word of a line is spoken. */
export const at = (id: VoId, n: number) => s(VO[id] + (words as unknown as Record<string, [string, number, number, number][]>)[id][n][1]);
export const SHOTS = {
	hook: [0, 66],
	clip: [66, 162],
	buried: [162, 250],
	brb: [250, 366],
	intro: [366, 550],
	steps: [550, 792],
	live: [792, 930],
	more: [930, 1102],
	cta: [1102, 1314],
} as const;
export const TOTAL = 1314;
