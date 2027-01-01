import { Easing, interpolate, spring } from "remotion";
export const FPS = 30;
export const s = (sec: number) => Math.round(sec * FPS);
export const C = { bg: "#101010", surface: "#181818", s2: "#232323", s3: "#2e2e2e", border: "#333333", fg: "#FCFCFC", muted: "#A0A0A0", accent: "#5F06F5", a2: "#7C4DFF", a3: "#9D7AFF", deep: "#281148", green: "#00CA6E", red: "#F31260", amber: "#F5A524" };
export const out = Easing.bezier(0.16, 1, 0.3, 1);
export const inout = Easing.bezier(0.65, 0, 0.35, 1);
export const inn = Easing.bezier(0.55, 0, 0.9, 0.4);
export const tw = (f: number, a: number, b: number, from = 0, to = 1, e: (n: number) => number = out) => interpolate(f, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: e });
export const sp = (f: number, start: number, damping = 14, stiffness = 150) => spring({ frame: f - start, fps: FPS, config: { damping, stiffness, mass: 0.8 } });
export const rnd = (i: number) => {
	const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
	return x - Math.floor(x);
};
