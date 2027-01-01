import React from "react";
import icons from "./icons.json";
import { C, rnd } from "../shared/lib";
import { CLIPS, ClipArt } from "../shared/ClipArt";
import { Logo } from "../shared/ui";
export const GRAD = "linear-gradient(120deg,#9c2494,#6512c4 45%,#4300d2)";
export const LILAC = "#B79BFF";
export const H: React.CSSProperties = { fontWeight: 850, letterSpacing: "-0.045em", lineHeight: 1.02, textAlign: "center" };
export const Icon: React.FC<{ n: keyof typeof icons; size: number; color?: string }> = ({ n, size, color = "#fff" }) => (
	<svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' style={{ flexShrink: 0 }}>
		{icons[n].map((d) => (
			<path key={d} d={d} />
		))}
	</svg>
);
/** Invented viewers in the flat clip-art style: two dots, one mouth, one shape on the head. */
const LOOK = [
	["#FF9E3D", "#FF5F6D", "#3A1430"],
	["#59D9FF", "#2B7BFF", "#0B1D4A"],
	["#FFE27A", "#F5A524", "#4A2508"],
	["#8DFF9B", "#1FAE6A", "#06321F"],
	["#FF9BE8", "#B43DFF", "#35084F"],
	["#FFD166", "#F31260", "#3F0419"],
];
export const Face: React.FC<{ i: number; size: number; ring?: string; dark?: boolean }> = ({ i, size, ring, dark }) => {
	const [a, b, ink] = LOOK[i % 6];
	const id = `fc${i}${dark ? "d" : ""}`;
	const head = dark ? "#3b2a63" : "#fff";
	const k = i % 6;
	return (
		<div style={{ width: size, height: size, borderRadius: 999, overflow: "hidden", flexShrink: 0, boxShadow: ring ? `0 0 0 ${size * 0.045}px ${ring}` : undefined }}>
			<svg viewBox='0 0 100 100' width={size} height={size} style={{ display: "block" }}>
				<defs>
					<linearGradient id={id} x1='0' y1='0' x2='1' y2='1'>
						<stop offset='0' stopColor={dark ? "#1d1433" : a} />
						<stop offset='1' stopColor={dark ? "#150e26" : b} />
					</linearGradient>
				</defs>
				<rect width='100' height='100' fill={`url(#${id})`} />
				<g fill={head}>
					{k === 0 ? (
						<path d='M50 30 C50 18 60 12 70 14 C68 26 60 30 50 30Z' />
					) : k === 1 ? (
						<>
							<rect x='46' y='12' width='8' height='18' rx='4' />
							<circle cx='50' cy='13' r='7' />
						</>
					) : k === 2 ? (
						<path d='M28 34 L34 14 L46 28 L54 28 L66 14 L72 34Z' />
					) : k === 3 ? (
						<>
							<path d='M26 42 L26 16 L46 30Z' />
							<path d='M74 42 L74 16 L54 30Z' />
						</>
					) : k === 4 ? (
						<>
							<circle cx='30' cy='30' r='11' />
							<circle cx='70' cy='30' r='11' />
						</>
					) : (
						<path d='M38 32 L44 12 L50 24 L56 12 L62 32Z' />
					)}
					<rect x='24' y='28' width='52' height='46' rx='21' />
					<path d='M16 100 C16 82 32 78 50 78 S84 82 84 100Z' />
				</g>
				{dark ? null : (
					<g fill={ink}>
						<circle cx='40' cy='50' r='4.4' />
						<circle cx='60' cy='50' r='4.4' />
						{k % 2 ? <ellipse cx='50' cy='61' rx='5' ry='4.5' /> : <path d='M42 59 Q50 68 58 59Z' />}
					</g>
				)}
			</svg>
		</div>
	);
};
/** December to November. Streams run on Tuesday, Thursday and Friday; the best night is a Friday in November. */
export const DAYS = Array.from({ length: 54 * 7 }, (_, i) => {
	const d = i % 7,
		w = Math.floor(i / 7);
	if (i < 1 || i > 365) return -1;
	if (i === 49 * 7 + 4) return 1;
	if (![1, 3, 4].includes(d) || rnd(i) < 0.12 || (w > 30 && w < 33)) return 0;
	return 0.3 + 0.5 * rnd(i + 900) + (d === 4 ? 0.12 : 0);
});
export const LIT = DAYS.flatMap((v, i) => (v > 0 ? [i] : []));
export const FoilCard: React.FC<{ w: number; h: number; i: number; name?: string; dark?: boolean; shine?: number }> = ({ w, h, i, name, dark, shine = -1 }) => {
	const k = w / 500;
	return (
		<div style={{ width: w, height: h, borderRadius: 44 * k, padding: 5 * k, background: "linear-gradient(135deg,#d9c4ff,#413f92 40%,#8d42f9 70%,#f0a8ff)", boxShadow: `0 40px 100px rgba(0,0,0,.6), 0 0 ${110 * k}px rgba(141,66,249,.5)` }}>
			<div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 39 * k, overflow: "hidden", background: "radial-gradient(120% 80% at 50% 35%,#47217f,#171020 75%)", padding: 32 * k, display: "flex", flexDirection: "column", alignItems: "center", boxSizing: "border-box" }}>
				<div style={{ alignSelf: "stretch", display: "flex", alignItems: "center", gap: 12 * k, fontSize: 36 * k, fontWeight: 800, letterSpacing: "-0.03em" }}>
					<Logo size={44 * k} />
					Clipped<span style={{ marginLeft: "auto", color: "#cfb9eb", fontWeight: 650, fontSize: 32 * k }}>2026</span>
				</div>
				<div style={{ margin: "auto 0", display: "flex", flexDirection: "column", alignItems: "center", gap: 20 * k }}>
					<div style={{ position: "relative", borderRadius: 999, padding: 8 * k, background: "linear-gradient(135deg,#b99aeb,#413f92,#8d42f9)", boxShadow: `0 0 ${60 * k}px #8d42f9aa` }}>
						<Face i={i} size={228 * k} dark={dark} />
						{dark ? <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 170 * k, fontWeight: 900 }}>?</div> : null}
					</div>
					<div style={{ fontSize: 60 * k, fontWeight: 850, letterSpacing: "-0.035em", lineHeight: 1.05 }}>{name ?? "???"}</div>
					<div style={{ display: "flex", alignItems: "center", gap: 12 * k, borderRadius: 999, border: "2px solid #b99aeb77", background: "#8d42f944", padding: `${10 * k}px ${24 * k}px`, fontSize: 34 * k, fontWeight: 700, color: "#eadcff" }}>
						<Icon n='Flame' size={38 * k} color='#eadcff' />
						Trigger Happy
					</div>
				</div>
				{shine >= 0 && shine <= 1 ? <div style={{ position: "absolute", top: "-30%", left: `${-60 + shine * 200}%`, width: "34%", height: "160%", transform: "rotate(18deg)", background: "linear-gradient(90deg,transparent,rgba(255,255,255,.4),transparent)" }} /> : null}
			</div>
		</div>
	);
};
/** The picture creators can save. It carries the same facts as the calendar scene. */
export const Poster: React.FC<{ w: number; t: number }> = ({ w, t }) => {
	const k = w / 800;
	const cell = 728 / 53;
	return (
		<div style={{ width: w, height: w, borderRadius: 40 * k, background: GRAD, position: "relative", overflow: "hidden", boxShadow: "0 50px 120px rgba(0,0,0,.65), inset 0 0 0 3px rgba(255,255,255,.18)" }}>
			<div style={{ position: "absolute", left: 0, top: 0, width: 800, height: 800, transform: `scale(${k})`, transformOrigin: "0 0" }}>
				<div style={{ position: "absolute", left: 36, top: 34, display: "flex", alignItems: "center", gap: 20 }}>
					<div style={{ width: 84, height: 84, borderRadius: 99, background: "#fff", color: "#5F06F5", display: "grid", placeItems: "center", fontSize: 50, fontWeight: 850 }}>N</div>
					<div>
						<div style={{ fontSize: 46, fontWeight: 850, letterSpacing: "-0.03em", lineHeight: 1.05 }}>novaplays</div>
						<div style={{ fontSize: 32, fontWeight: 600, opacity: 0.85 }}>Clipped 2026</div>
					</div>
				</div>
				<div style={{ position: "absolute", right: 36, top: 34 }}>
					<Logo size={84} />
				</div>
				<div style={{ position: "absolute", left: 32, top: 134, fontSize: 178, fontWeight: 850, letterSpacing: "-0.06em", lineHeight: 1 }}>668</div>
				<div style={{ position: "absolute", left: 392, top: 168, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
					<div style={{ fontSize: 62 }}>clips</div>
					<div style={{ fontSize: 38 }}>from 155 people</div>
				</div>
				<div style={{ position: "absolute", left: 36, top: 328, width: 728, height: 306, borderRadius: 24, overflow: "hidden" }}>
					<div style={{ position: "absolute", left: 0, top: -52, width: 728, height: 410 }}>
						<ClipArt i={1} t={t} />
					</div>
					<div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "40px 24px 16px", background: "linear-gradient(transparent,rgba(0,0,0,.8))", fontSize: 36, fontWeight: 750 }}>{CLIPS[1].title}</div>
				</div>
				{DAYS.map((v, i) => (v < 0 || i >= 53 * 7 ? null : <div key={i} style={{ position: "absolute", left: 36 + Math.floor(i / 7) * cell, top: 662 + (i % 7) * cell, width: cell - 3, height: cell - 3, borderRadius: 3, background: `rgba(255,255,255,${v ? 0.35 + 0.65 * v : 0.13})` }} />))}
			</div>
		</div>
	);
};
export { C };
