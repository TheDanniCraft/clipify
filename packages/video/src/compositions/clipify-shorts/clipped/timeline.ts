import words from "./words.json";
import { s } from "../shared/lib";
export const VO = { hook: 0.2, intro: 2.6, year: 6.8, night: 11.2, vote: 15.3, win: 19.0, share: 23.5, cta: 26.7 } as const;
export const DUR = { hook: 1.37, intro: 3.48, year: 2.12, night: 2.77, vote: 2.6, win: 1.98, share: 1.61, cta: 3.44 };
/** Start in seconds and gain that brings the track to the level of House Vibez. */
export const MUSIC = { file: "this-our-year", from: 3.35, gain: 2.02 };
export type Id = keyof typeof VO;
/** Global frame at which the nth word of a line is spoken. */
export const at = (id: Id, n: number) => s(VO[id] + (words as unknown as Record<string, [string, number, number, number][]>)[id][n][1]);
export const SHOTS: Record<Id, [number, number]> = { hook: [0, 72], intro: [72, 198], year: [198, 330], night: [330, 453], vote: [453, 562], win: [562, 698], share: [698, 794], cta: [794, 996] };
export const TOTAL = 996;
