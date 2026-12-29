import words from "./words.json";
import { s } from "../shared/lib";
export const VO = { hook: 0.1, open: 3.12, guess: 5.95, nope: 8.0, reveal: 9.0, lurk: 10.45, cta: 14.55 } as const;
export const DUR = { hook: 2.91, open: 2.58, guess: 1.49, nope: 0.5, reveal: 0.95, lurk: 2.14, cta: 2.24 };
/** Start in seconds and gain that brings the track to the level of House Vibez. */
export const MUSIC = { file: "this-our-year", from: 3.35, gain: 2.02 };
export type Id = keyof typeof VO;
type Word = [string, number, number, number];
export const WORDS = words as unknown as Record<Id, Word[]>;
/** Global frame at which the nth word of a line is spoken. The transcript splits "Clipify" into three words. */
export const at = (id: Id, n: number) => s(VO[id] + WORDS[id][n][1]);
/** Scene starts. "nope" and "hi" show the streamer full screen, all others are split like a Twitch clip. */
export const CUT = { hook: 0, open: 92, guess: 176, nope: 238, reveal: 266, lurk: 312, hi: 382, cta: 434 } as const;
export const TOTAL = 546;
