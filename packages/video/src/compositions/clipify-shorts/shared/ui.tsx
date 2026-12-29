import React from "react";
import { C, sp, tw } from "./lib";
import { CLIPS, ClipArt } from "./ClipArt";
export const abs = (x: number, y: number, w?: number, h?: number): React.CSSProperties => ({ position: "absolute", left: x, top: y, width: w, height: h });
export const Logo: React.FC<{ size: number }> = ({ size }) => (
	<svg viewBox='0 0 134.4 158' width={size * 0.85} height={size}>
		<defs>
			<linearGradient id='lg' x1='-13.6' y1='24.8' x2='77' y2='115.4' gradientUnits='userSpaceOnUse'>
				<stop offset='0' stopColor='#826aad' />
				<stop offset='.4' stopColor='#6355a0' />
				<stop offset='.8' stopColor='#4a4595' />
				<stop offset='1' stopColor='#413f92' />
			</linearGradient>
		</defs>
		<path d='M28.1,30.8l100.3,57.7c3.1,1.8,3.1,6.2,0,7.9l-100,57.7c-3.1,1.8-6.9-.4-6.9-4l-.3-115.4c0-3.5,3.8-5.8,6.9-4Z' fill='#2a2a65' />
		<path d='M11.5,4.8l106.3,61.2c3.2,1.9,3.2,6.6,0,8.4L11.9,135.5c-3.2,1.9-7.3-.5-7.3-4.2l-.4-122.3c0-3.7,4-6.1,7.3-4.2Z' fill='url(#lg)' />
		<path d='M33.6,48.2l35.6,20.5c1.2.7,1.2,2.4,0,3.1l-35.5,20.5c-1.2.7-2.7-.2-2.7-1.5v-41c-.1-1.4,1.3-2.2,2.5-1.5Z' fill='#fff' />
	</svg>
);
export const Twitch: React.FC<{ size: number; color?: string }> = ({ size, color = "#fff" }) => (
	<svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='2.2' strokeLinejoin='round' strokeLinecap='round'>
		<path d='M4 5v11a1 1 0 0 0 1 1h2v4l4-4h5.6c.3 0 .5-.1.7-.3l2.4-2.4c.2-.2.3-.4.3-.7V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1z' />
		<path d='M16 8v4M12 8v4' />
	</svg>
);
export const Check: React.FC<{ size: number; p?: number; color?: string }> = ({ size, p = 1, color = "#fff" }) => (
	<svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='3.4' strokeLinecap='round' strokeLinejoin='round'>
		<path d='M5 12.5l4.6 4.6L19 7.5' pathLength={1} strokeDasharray='1' strokeDashoffset={1 - p} />
	</svg>
);
export const Eye: React.FC<{ size: number; color?: string }> = ({ size, color = "#fff" }) => (
	<svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='2.2'>
		<path d='M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z' />
		<circle cx='12' cy='12' r='3' />
	</svg>
);
export const Scissors: React.FC<{ size: number }> = ({ size }) => (
	<svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='#fff' strokeWidth='2.4' strokeLinecap='round'>
		<circle cx='6' cy='6.5' r='3' />
		<circle cx='6' cy='17.5' r='3' />
		<path d='M8.6 8.2L20 17M8.6 15.8L20 7' />
	</svg>
);
/** A clip card. gray 0..1 drains its colour. */
export const ClipCard: React.FC<{ i: number; w: number; t: number; gray?: number; meta?: boolean }> = ({ i, w, t, gray = 0, meta = true }) => (
	<div style={{ width: w, borderRadius: w * 0.045, overflow: "hidden", background: C.s2, boxShadow: "0 30px 70px rgba(0,0,0,.55), inset 0 0 0 2px rgba(255,255,255,.09)", filter: gray ? `grayscale(${gray}) brightness(${1 - gray * 0.45})` : undefined }}>
		<div style={{ height: (w * 9) / 16, position: "relative" }}>
			<ClipArt i={i} t={t} />
			<div style={{ position: "absolute", right: w * 0.03, bottom: w * 0.03, background: "rgba(0,0,0,.75)", borderRadius: w * 0.015, padding: `${w * 0.008}px ${w * 0.018}px`, fontSize: w * 0.05, fontWeight: 600 }}>{CLIPS[i % 6].len}</div>
		</div>
		{meta ? (
			<div style={{ padding: `${w * 0.032}px ${w * 0.045}px ${w * 0.042}px` }}>
				<div style={{ fontSize: w * 0.068, fontWeight: 700, whiteSpace: "nowrap" }}>{CLIPS[i % 6].title}</div>
				<div style={{ fontSize: w * 0.05, color: C.muted, marginTop: w * 0.008 }}>clipped by {CLIPS[i % 6].by}</div>
			</div>
		) : null}
	</div>
);
/** Clipify overlay chrome, matching the product: streamer pill, countdown, clip title, gradient progress. */
export const Overlay: React.FC<{ i: number; w: number; p: number; show?: number }> = ({ i, w, p, show = 1 }) => {
	const k = w / 1000;
	const box: React.CSSProperties = { position: "absolute", background: C.deep, borderRadius: 18 * k };
	return (
		<div style={{ position: "absolute", inset: 0 }}>
			<div style={{ ...box, left: 0, top: 0, borderRadius: `0 0 ${20 * k}px 0`, padding: `${16 * k}px ${26 * k}px ${16 * k}px ${18 * k}px`, display: "flex", gap: 16 * k, alignItems: "center", transform: `translateY(${(show - 1) * 110}%)` }}>
				<div style={{ width: 60 * k, height: 60 * k, borderRadius: 99, background: `linear-gradient(135deg,${C.a3},${C.accent})`, display: "grid", placeItems: "center", fontWeight: 800, fontSize: 32 * k }}>N</div>
				<div>
					<div style={{ fontSize: 34 * k, fontWeight: 700, lineHeight: 1.15 }}>novaplays</div>
					<div style={{ fontSize: 27 * k, opacity: 0.8 }}>Playing clips</div>
				</div>
			</div>
			<div style={{ ...box, right: 14 * k, top: 14 * k, width: 84 * k, height: 84 * k, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 36 * k, fontWeight: 700, transform: `scale(${show})` }}>{Math.max(1, Math.ceil(24 * (1 - p)))}</div>
			<div style={{ ...box, right: 0, bottom: 12 * k, borderRadius: `${20 * k}px 0 0 0`, padding: `${14 * k}px ${22 * k}px`, textAlign: "right", transform: `translateX(${(1 - show) * 110}%)` }}>
				<div style={{ fontSize: 35 * k, fontWeight: 700 }}>{CLIPS[i % 6].title}</div>
				<div style={{ fontSize: 28 * k, opacity: 0.85 }}>clipped by {CLIPS[i % 6].by}</div>
			</div>
			<div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 12 * k, background: "rgba(0,0,0,.6)" }}>
				<div style={{ width: `${p * 100}%`, height: "100%", background: "linear-gradient(90deg,#26018E,#8D42F9)" }} />
			</div>
		</div>
	);
};
export const Stream: React.FC<{ w: number; viewers: number; children: React.ReactNode; glow?: number }> = ({ w, viewers, children, glow = 0 }) => (
	<div style={{ width: w, borderRadius: 30, background: C.surface, boxShadow: `0 40px 100px rgba(0,0,0,.6), 0 0 ${120 * glow}px rgba(124,77,255,${0.6 * glow}), inset 0 0 0 3px ${glow > 0.3 ? C.a2 : C.border}`, overflow: "hidden", padding: 14 }}>
		<div style={{ position: "relative", height: ((w - 28) * 9) / 16, borderRadius: 20, overflow: "hidden", background: "#000" }}>{children}</div>
		<div style={{ display: "flex", alignItems: "center", gap: 20, padding: "18px 14px 8px" }}>
			<div style={{ background: C.red, borderRadius: 10, padding: "5px 16px", fontWeight: 800, fontSize: 32 }}>LIVE</div>
			<div style={{ fontSize: 36, fontWeight: 700 }}>novaplays</div>
			<div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", fontSize: 36, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
				<Eye size={40} />
				{viewers}
			</div>
		</div>
	</div>
);
const COL = ["#ff7eb6", "#59d9ff", "#ffd166", "#8dff9b", "#c9a6ff", "#ff9e6b"];
/** Chat rows stack upward from the bottom as messages arrive. */
export const Chat: React.FC<{ f: number; msgs: [number, string, string][]; w: number; rows?: number; size?: number }> = ({ f, msgs, w, rows = 3, size = 40 }) => {
	const rowH = size * 2.05;
	return (
		<div style={{ position: "relative", width: w, height: rows * rowH, overflow: "hidden" }}>
			{msgs.map(([st, who, txt], i) => {
				if (f < st) return null;
				let up = 0;
				for (let j = i + 1; j < msgs.length; j++) up += sp(f, msgs[j][0], 18, 190);
				const p = sp(f, st + 4, 15, 190);
				const o = tw(f, st + 4, st + 9) * Math.max(0, Math.min(1, rows - up));
				return (
					<div key={i} style={{ position: "absolute", left: 0, bottom: up * rowH + 8, opacity: o, transform: `translateX(${(1 - p) * -60}px)`, background: C.s2, borderRadius: size * 0.6, padding: `${size * 0.32}px ${size * 0.6}px`, fontSize: size, whiteSpace: "nowrap", fontWeight: 600 }}>
						<span style={{ color: COL[(who.length * 7 + who.charCodeAt(0) + who.charCodeAt(1)) % 6], fontWeight: 800 }}>{who}</span>&nbsp; {txt}
					</div>
				);
			})}
		</div>
	);
};
export const Tap: React.FC<{ f: number; at: number; x: number; y: number }> = ({ f, at, x, y }) => {
	const p = tw(f, at - 16, at - 2);
	const o = tw(f, at - 16, at - 10) * tw(f, at + 12, at + 20, 1, 0);
	const press = f >= at && f < at + 5 ? 0.86 : 1;
	const r = tw(f, at, at + 16);
	return (
		<>
			<div style={{ ...abs(x - 90, y - 90, 180, 180), borderRadius: 999, border: "6px solid #fff", opacity: f >= at ? (1 - r) * 0.8 : 0, transform: `scale(${0.2 + r})` }} />
			<svg width='110' height='110' viewBox='0 0 24 24' style={{ ...abs(x - 22 + (1 - p) * 160, y - 12 + (1 - p) * 220), opacity: o, transform: `scale(${press})`, transformOrigin: "20% 10%", filter: "drop-shadow(0 10px 14px rgba(0,0,0,.6))" }}>
				<path d='M5 2.5l14 10.2-6.3 1L9.6 20z' fill='#fff' stroke='#101010' strokeWidth='1.4' strokeLinejoin='round' />
			</svg>
		</>
	);
};
