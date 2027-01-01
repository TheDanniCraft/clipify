import words from "./words.json";
import { s } from "../shared/lib";
/** Sentences are 0.35 to 0.55 s apart, so each one can land before the next starts. */
export const VO = { hook: 0.1, open: 3.35, guess: 6.25, nope: 8.25, reveal: 9.15, lurk: 10.55, cta: 14.8, free: 16.8 } as const;
export const DUR = { hook: 2.9, open: 2.5, guess: 1.46, nope: 0.45, reveal: 0.92, lurk: 2.0, cta: 1.61, free: 0.63 };
/** Start in seconds and gain that brings the track to the level of House Vibez. */
export const MUSIC = { file: "this-our-year", from: 3.22, gain: 2.02 };
export type Id = keyof typeof VO;
type Word = [string, number, number, number];
export const WORDS = words as unknown as Record<Id, Word[]>;
/** Global frame at which the nth word of a line is spoken. */
export const at = (id: Id, n: number) => s(VO[id] + WORDS[id][n][1]);
/** Scene starts. "nope" and "hi" show the streamer full screen, all others are split like a Twitch clip. */
export const CUT = { hook: 0, open: 97, guess: 184, nope: 245, reveal: 271, lurk: 313, hi: 388, cta: 441 } as const;
export const TOTAL = 560;
