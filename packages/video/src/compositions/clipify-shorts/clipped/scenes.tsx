import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { abs, Chat, Check, ClipCard, Logo, Tap } from "../shared/ui";
import { CLIPS, ClipArt } from "../shared/ClipArt";
import { useFmt } from "../shared/format";
import { C, inn, inout, rnd, sp, tw } from "../shared/lib";
import { at, Id, SHOTS } from "./timeline";
import { DAYS, Face, FoilCard, GRAD, H, Icon, LILAC, LIT, Poster } from "./parts";
const useG = (id: Id) => useCurrentFrame() + SHOTS[id][0];
const lin = (x: number) => x;
const rise = (g: number, f: number): React.CSSProperties => ({ opacity: tw(g, f, f + 7), transform: `translateY(${(1 - tw(g, f, f + 14)) * 46}px)` });
const surface: React.CSSProperties = { background: C.surface, borderRadius: 30, boxShadow: `inset 0 0 0 2px ${C.border}` };

export const Hook: React.FC = () => {
	const g = useG("hook");
	const wide = useFmt() === "wide";
	const ex = tw(g, 66, 73, 0, 1, inn);
	const m = sp(g, at("hook", 3) - 2, 10, 210);
	const dim = (n: number) => tw(g, at("hook", n) - 3, at("hook", n) + 2, 0.35, 1);
	const who = Math.floor(g / 5) % 6;
	return (
		<AbsoluteFill style={{ opacity: 1 - ex, transform: `translateY(${-ex * 240}px)` }}>
			<div style={{ ...(wide ? abs(-1010, 390, 1010) : abs(20, 205, 1040)), ...H, fontSize: 118 }}>
				{["Who", "clipped", "you"].map((w, i) => (
					<span key={w} style={{ opacity: i ? dim(i) : 1 }}>
						{w}{" "}
					</span>
				))}
			</div>
			<div style={{ ...(wide ? abs(-1010, 520, 1010) : abs(20, 330, 1040)), ...H, fontSize: 206, color: LILAC, opacity: tw(g, at("hook", 3) - 3, at("hook", 3) + 2, 0.3, 1), transform: `scale(${0.92 + 0.08 * m}) rotate(${-2.5 * m}deg)` }}>the most</div>
			<div style={{ ...(wide ? abs(-1010, 760, 1010) : abs(20, 556, 1040)), ...H, fontSize: 118, opacity: dim(5) }}>this year?</div>
			{[0, 1, 2, 3, 4, 5].map((i) => {
				const x = [70, 850, 20, 900, 90, 830][i],
					y = (wide ? -250 : 0) + [760, 740, 980, 960, 1200, 1210][i];
				return (
					<div key={i} style={{ ...abs(x, y), transform: `translateY(${8 * Math.sin(g / 14 + i * 1.3)}px) scale(${who === i ? 1.14 : 1})`, opacity: who === i ? 1 : 0.62 }}>
						<Face i={i} size={164} ring={who === i ? LILAC : "rgba(255,255,255,.16)"} />
					</div>
				);
			})}
			<div style={{ ...abs(305, wide ? 420 : 732), transform: `perspective(1400px) rotateY(${9 * Math.sin(g / 17)}deg) rotateZ(${-2 + g * 0.03}deg) scale(${tw(g, 0, 72, 1, 1.05, lin)})` }}>
				<FoilCard w={470} h={620} i={who} dark />
			</div>
		</AbsoluteFill>
	);
};

export const Intro: React.FC = () => {
	const g = useG("intro");
	const p = sp(g, 68, 13, 150);
	const n = sp(g, at("intro", 1) - 1, 10, 200);
	const fan = at("intro", 5) - 3;
	const ex = tw(g, 192, 199, 0, 1, inn);
	const pos = [
		[20, 215, -8],
		[560, 195, 7],
		[-20, 1000, 6],
		[590, 1010, -7],
		[290, 170, -2],
		[285, 1050, 3],
	];
	return (
		<AbsoluteFill style={{ transform: `scale(${1 + ex * 0.25})`, opacity: 1 - ex }}>
			{pos.map(([x, y, r], i) => {
				const q = sp(g, fan + i * 3, 14, 130);
				if (g < fan + i * 3) return null;
				return (
					<div key={i} style={{ ...abs(x, y), zIndex: i > 3 ? 1 : 0, transform: `translate(${(320 - x) * (1 - q)}px, ${(620 - y) * (1 - q) + 6 * Math.sin(g / 20 + i)}px) rotate(${r * q}deg) scale(${0.5 + 0.5 * q})` }}>
						<ClipCard i={i} w={500} t={g + i * 15} meta={false} />
					</div>
				);
			})}
			<div style={{ ...abs(60, 455, 960, 600), zIndex: 2, borderRadius: 56, background: GRAD, overflow: "hidden", boxShadow: "0 50px 130px rgba(0,0,0,.7), inset 0 0 0 3px rgba(255,255,255,.2)", transform: `scale(${(0.6 + 0.4 * p) * (1 + tw(g, 80, 198, 0, 0.03, lin))})`, opacity: Math.min(1, p * 1.6) }}>
				{Array.from({ length: 77 }, (_, i) => (
					<div key={i} style={{ ...abs(500 + (i % 11) * 60, 12 + Math.floor(i / 11) * 84, 50, 50), borderRadius: 10, background: "#fff", opacity: (0.04 + 0.3 * (rnd(i + 5) > 0.6 ? rnd(i) : 0)) * ((i % 11) / 10) * tw(g, 84 + (i % 11) * 2, 96 + (i % 11) * 2) }} />
				))}
				<div style={{ position: "absolute", left: 60, top: 60, display: "flex", alignItems: "center", gap: 20, fontSize: 64, fontWeight: 800, letterSpacing: "-0.04em" }}>
					<Logo size={84} />
					Clipify
				</div>
				<div style={{ position: "absolute", left: 54, top: 175, fontSize: 196, fontWeight: 850, letterSpacing: "-0.06em", lineHeight: 1 }}>Clipped</div>
				<div style={{ position: "absolute", left: 50, top: 355, fontSize: 220, fontWeight: 850, letterSpacing: "-0.06em", lineHeight: 0.95, color: "#E9DDFF", transformOrigin: "0 60%", transform: `scale(${0.7 + 0.3 * n})`, opacity: Math.min(1, n * 1.6) }}>2026</div>
			</div>
		</AbsoluteFill>
	);
};

export const Year: React.FC = () => {
	const g = useG("year");
	const from = at("year", 1) - 6,
		to = at("year", 7) + 14;
	const p = tw(g, from, to, 0, 1, inout);
	const lit = Math.floor(p * LIT.length);
	const total = LIT.reduce((a, i) => a + DAYS[i], 0);
	const n = p >= 1 ? 668 : Math.round((LIT.slice(0, lit).reduce((a, i) => a + DAYS[i], 0) / total) * 668);
	const e = at("year", 4) - 3;
	const cell = 36;
	const cx = (i: number) => 60 + (Math.floor(i / 7) % 27) * cell;
	const cy = (i: number) => 640 + (i >= 189 ? 300 : 0) + (i % 7) * cell;
	const order = new Map(LIT.map((d, j) => [d, j]));
	return (
		<AbsoluteFill style={{ opacity: 1 - tw(g, 327, 331) }}>
			<div style={{ ...abs(0, 205, 1080), textAlign: "center", fontSize: 34, fontWeight: 650, color: C.muted }}>novaplays, example channel</div>
			<div style={{ ...abs(0, 252, 1080), ...H, fontSize: 190, color: LILAC, fontVariantNumeric: "tabular-nums" }}>{n} clips</div>
			<div style={{ ...abs(0, 462, 1080), ...H, fontSize: 88, ...rise(g, e) }}>from {Math.round(tw(g, e, to, 40, 155, inout))} people</div>
			{DAYS.map((v, i) => {
				if (v < 0) return null;
				const j = order.get(i);
				const on = j !== undefined && j < lit;
				const b = on ? Math.max(0, 1 - (lit - j!) / 9) * (1 - tw(g, to, to + 8)) : 0;
				return <div key={i} style={{ ...abs(cx(i), cy(i), cell - 6, cell - 6), borderRadius: 7, background: on ? `color-mix(in oklab, #9D6BFF ${35 + v * 65}%, #2e2e2e)` : "#262329", transform: `scale(${1 + b * 0.5})`, boxShadow: on && v === 1 ? "0 0 0 4px #fff" : undefined, zIndex: b ? 1 : 0 }} />;
			})}
			{Array.from({ length: 11 }, (_, i) => {
				const j = Math.floor(((i + 0.8) / 11.5) * LIT.length);
				let land = from;
				while (land < to && tw(land, from, to, 0, 1, inout) * LIT.length < j) land++;
				const q = tw(g, land - 17, land, 0, 1, inout);
				if (q <= 0 || q >= 1) return null;
				const w = 330 * (1 - q) + 30 * q;
				const sx = i % 2 ? 1130 : -400,
					sy = 560 + 640 * rnd(i + 3);
				return (
					<div key={i} style={{ ...abs(sx + (cx(LIT[j]) - sx) * q, sy + (cy(LIT[j]) - sy) * q - 170 * Math.sin(q * Math.PI)), zIndex: 3, transform: `rotate(${(1 - q) * (i % 2 ? 16 : -16)}deg)` }}>
						<ClipCard i={i} w={w} t={g + i * 9} meta={false} />
					</div>
				);
			})}
			<div style={{ ...abs(0, 1212, 1080), display: "flex", justifyContent: "center" }}>
				{Array.from({ length: 11 }, (_, i) => (
					<div key={i} style={{ marginLeft: i ? -12 : 0, transform: `scale(${sp(g, e + 3 + i * 3, 12, 190)})`, filter: i > 5 ? `hue-rotate(${i * 47}deg)` : undefined }}>
						<Face i={i * 5 + (i > 5 ? 2 : 0)} size={88} ring={C.bg} />
					</div>
				))}
			</div>
		</AbsoluteFill>
	);
};

const TOAST: [number, string, string][] = [
	[1, "ONE HP LEFT", "first"],
	[3, "i was there", "4 seconds later"],
	[5, "clip it clip it", "9 seconds later"],
];
export const Night: React.FC = () => {
	const g = useG("night");
	const cut = at("night", 6) - 4;
	const two = g >= cut;
	const hit = at("night", 7);
	const k = Math.min(22, Math.floor(tw(g, 330, cut, 0, 23, lin)));
	const min = Math.round(tw(g, 330, cut, 18 * 60 + 42, 24 * 60 + 38, lin));
	const clock = `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
	const shot = two ? 1 : Math.floor((g - 330) / 8) % 6;
	const cutAt = two ? cut : 330 + Math.floor((g - 330) / 8) * 8;
	return (
		<AbsoluteFill style={{ opacity: 1 - tw(g, 450, 454) }}>
			{two ? (
				<div style={{ ...abs(20, 212, 1040), ...H, fontSize: 94, ...rise(g, cut) }}>
					One moment.
					<br />
					<span style={{ color: LILAC }}>5 people hit clip.</span>
				</div>
			) : (
				<div style={{ ...abs(20, 212, 1040), ...H, fontSize: 94, ...rise(g, 326) }}>
					Your biggest night.
					<br />
					<span style={{ color: LILAC }}>23 clips.</span>
				</div>
			)}
			<div style={{ ...abs(90, 440, 900, 506), borderRadius: 34, overflow: "hidden", boxShadow: "0 40px 100px rgba(0,0,0,.6), 0 0 0 5px rgba(157,122,255,.65), 0 0 100px rgba(124,77,255,.4)" }}>
				<div style={{ position: "absolute", inset: 0, transform: `scale(${tw(g, cutAt, cutAt + (two ? 60 : 10), 1.1, 1)})` }}>
					<ClipArt i={shot} t={g * (two ? 1 : 2)} />
				</div>
				<div style={{ position: "absolute", left: 0, bottom: 0, height: 14, width: `${two ? tw(g, cut, 453, 5, 100, lin) : ((k + 1) / 23) * 100}%`, background: "linear-gradient(90deg,#7C4DFF,#D9A8FF)" }} />
			</div>
			{two ? (
				TOAST.map(([i, t, d], j) => {
					const st = hit + j * 8;
					if (g < st) return null;
					const p = sp(g, st, 14, 190);
					return (
						<div key={t} style={{ ...abs(90, 968 + j * 108, 900, 98), ...surface, background: C.s2, borderRadius: 24, display: "flex", alignItems: "center", gap: 22, padding: "0 24px", boxSizing: "border-box", transform: `translateY(${(1 - p) * 70}px) scale(${0.85 + 0.15 * p})`, opacity: Math.min(1, p * 1.5) }}>
							<Face i={i} size={68} />
							<div style={{ fontSize: 42, fontWeight: 800, letterSpacing: "-0.02em" }}>{t}</div>
							<div style={{ marginLeft: "auto", fontSize: 32, color: C.muted, fontWeight: 600 }}>{d}</div>
						</div>
					);
				})
			) : (
				<div style={{ ...abs(90, 985, 900), display: "flex", alignItems: "baseline", justifyContent: "space-between", fontVariantNumeric: "tabular-nums" }}>
					<span style={{ fontSize: 210, fontWeight: 850, letterSpacing: "-0.05em", lineHeight: 1 }}>{clock}</span>
					<span style={{ fontSize: 52, fontWeight: 700, color: C.muted }}>clip {k + 1} of 23</span>
				</div>
			)}
		</AbsoluteFill>
	);
};

const AWARDS = [
	["Flame", "Trigger Happy", "Makes the most clips", 3],
	["ClockHour11", "Night Owl", "Usually clips the latest", 4],
	["Hourglass", "Storyteller", "Makes the longest clips", 2],
	["Star", "Main Character", "Named in the most titles", 5],
] as const;
export const Vote: React.FC = () => {
	const g = useG("vote");
	const first = at("vote", 4);
	const pick = [first, first + 8, first + 14, first + 20];
	const lock = at("vote", 9) + 6;
	const names = CLIPS.map((c) => c.by);
	return (
		<AbsoluteFill style={{ opacity: 1 - tw(g, 559, 563) }}>
			<div style={{ ...abs(0, 215, 1080), ...H, fontSize: 98, ...rise(g, 449) }}>
				Who wins
				<br />
				<span style={{ color: LILAC }}>your awards?</span>
			</div>
			{AWARDS.map(([ic, t, c, v], i) => {
				const p = sp(g, 450 + i * 3, 14, 170);
				const on = g >= pick[i];
				const q = sp(g, pick[i], 11, 210);
				return (
					<div key={t} style={{ ...abs(60 + (i % 2) * 490, 448 + Math.floor(i / 2) * 338, 470, 318), ...surface, borderRadius: 38, background: on ? "#2b1a52" : C.s2, boxShadow: `inset 0 0 0 ${on ? 5 : 2}px ${on ? C.a3 : C.border}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", transform: `scale(${(0.7 + 0.3 * p) * (g >= pick[i] && g < pick[i] + 4 ? 0.96 : 1)})`, opacity: Math.min(1, p * 1.5) }}>
						{on ? (
							<>
								<div style={{ transform: `scale(${q})` }}>
									<Face i={v} size={140} />
								</div>
								<div style={{ fontSize: 46, fontWeight: 850, letterSpacing: "-0.03em", marginTop: 16 }}>{names[v]}</div>
								<div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 34, fontWeight: 650, color: "#cdb8ff", marginTop: 4 }}>
									<Icon n={ic} size={36} color='#cdb8ff' />
									{t}
								</div>
							</>
						) : (
							<>
								<div style={{ width: 130, height: 130, borderRadius: 99, background: "#33205e", display: "grid", placeItems: "center" }}>
									<Icon n={ic} size={74} color='#cdb8ff' />
								</div>
								<div style={{ fontSize: 48, fontWeight: 850, letterSpacing: "-0.03em", marginTop: 18 }}>{t}</div>
								<div style={{ fontSize: 33, color: C.muted, fontWeight: 550, marginTop: 4 }}>{c}</div>
							</>
						)}
					</div>
				);
			})}
			<div style={{ ...abs(240, 1142, 600, 126), borderRadius: 999, background: g >= lock ? "#fff" : C.accent, color: g >= lock ? C.accent : "#fff", display: "flex", alignItems: "center", justifyContent: "center", gap: 20, fontSize: 60, fontWeight: 850, letterSpacing: "-0.03em", opacity: tw(g, 470, 480), transform: `scale(${g >= lock && g < lock + 5 ? 0.93 : 1})`, boxShadow: "0 24px 60px rgba(95,6,245,.5)" }}>
				<Icon n='Lock' size={58} color={g >= lock ? C.accent : "#fff"} />
				{g >= lock ? "Locked in" : "Lock in"}
			</div>
			<Tap f={g} at={first} x={295} y={640} />
			<Tap f={g} at={lock} x={620} y={1215} />
		</AbsoluteFill>
	);
};

const RANK: [number, string, string][] = [
	[0, "pixelmango", "64 clips"],
	[3, "mossyfox", "51 clips"],
	[1, "noodlebyte", "38 clips"],
];
export const Win: React.FC = () => {
	const g = useG("win");
	const f0 = at("win", 1) - 2;
	const r = tw(g, f0, f0 + 20, 180, 0, inout);
	const back = r > 90;
	const done = f0 + 13;
	const glow = tw(g, done, done + 14);
	return (
		<AbsoluteFill style={{ opacity: 1 - tw(g, 695, 699) }}>
			<div style={{ ...abs(540 - 800, 720 - 800, 1600, 1600), borderRadius: 9999, background: "radial-gradient(circle, rgba(141,66,249,.75), rgba(95,6,245,.2) 42%, transparent 66%)", transform: `scale(${0.5 + 0.5 * glow})`, opacity: glow }} />
			{glow > 0
				? Array.from({ length: 26 }, (_, i) => {
						const a = (i / 26) * Math.PI * 2 + rnd(i),
							d = tw(g, done, done + 40 + 20 * rnd(i + 7), 120, 480 + 260 * rnd(i + 40));
						return <div key={i} style={{ ...abs(540 + Math.cos(a) * d - 9, 690 + Math.sin(a) * d * 0.85 + tw(g, done, done + 60, 0, 110, inn), 18, 26), borderRadius: 5, background: [LILAC, "#FF7EB6", "#FFD166", "#59D9FF"][i % 4], transform: `rotate(${i * 40 + g * 5}deg)`, opacity: 1 - tw(g, done + 24, done + 58, 0, 1, lin) }} />;
					})
				: null}
			<div style={{ ...abs(20, 205, 1040), ...H, fontSize: 92, ...rise(g, 558) }}>{back ? "Your top clipper is" : <span style={{ color: LILAC }}>It was pixelmango!</span>}</div>
			<div style={{ ...abs(310, 330), transform: `perspective(1500px) rotateY(${back ? r - 180 : r}deg) rotateZ(${-1.5 + 1.5 * Math.sin(g / 24)}deg) scale(${1 + 0.05 * sp(g, done, 9, 200)})` }}>
				<FoilCard w={460} h={610} i={back ? 3 : 0} dark={back} name={back ? undefined : "pixelmango"} shine={tw(g, done + 6, done + 34, 0, 1, lin) || -1} />
			</div>
			{RANK.map(([i, n, c], j) => {
				const st = done + 14 + j * 5;
				if (g < st) return null;
				const p = sp(g, st, 15, 180);
				return (
					<div key={n} style={{ ...abs(90, 978 + j * 104, 900, 94), borderRadius: 24, background: j ? C.s2 : "#3a2170", boxShadow: `inset 0 0 0 ${j ? 2 : 4}px ${j ? C.border : C.a3}`, display: "flex", alignItems: "center", gap: 22, padding: "0 28px", boxSizing: "border-box", fontSize: 42, fontWeight: j ? 700 : 850, transform: `translateY(${(1 - p) * 60}px)`, opacity: Math.min(1, p * 1.5) }}>
						<span style={{ width: 28, color: j ? C.muted : LILAC }}>{j + 1}</span>
						<Face i={i} size={66} />
						{n}
						{j === 1 ? <span style={{ fontSize: 30, fontWeight: 750, background: C.a2, borderRadius: 99, padding: "6px 20px" }}>Your vote</span> : null}
						<span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>{c}</span>
					</div>
				);
			})}
		</AbsoluteFill>
	);
};

export const Share: React.FC = () => {
	const g = useG("share");
	const p = sp(g, 692, 14, 150);
	const tap = at("share", 2) + 4;
	const ok = g >= tap;
	const th = at("share", 4);
	return (
		<AbsoluteFill style={{ opacity: 1 - tw(g, 791, 795) }}>
			<div style={{ ...abs(150, 205), transform: `translateY(${(1 - p) * 900}px) rotate(${-2 + (1 - p) * 12}deg) scale(${g >= tap && g < tap + 5 ? 0.98 : 1})` }}>
				<Poster w={780} t={g} />
			</div>
			<div style={{ ...abs(790, 850, 170, 170), borderRadius: 99, background: ok ? C.green : "#fff", display: "grid", placeItems: "center", boxShadow: "0 24px 60px rgba(0,0,0,.55)", transform: `scale(${sp(g, 708, 12, 200) * (g >= tap && g < tap + 5 ? 0.86 : 1)})` }}>{ok ? <Check size={104} p={tw(g, tap + 2, tap + 12)} /> : <Icon n='Download' size={92} color={C.accent} />}</div>
			<Tap f={g} at={tap} x={876} y={936} />
			<div style={abs(110, 1040)}>
				<Chat
					f={g}
					w={900}
					size={42}
					msgs={[
						[th - 3, "novaplays", "thank you chat!"],
						[th + 9, "pixelmango", "told you i clip a lot"],
						[th + 18, "zapfruit", "what a year"],
					]}
				/>
			</div>
		</AbsoluteFill>
	);
};

export const Cta: React.FC = () => {
	const g = useG("cta");
	const wide = useFmt() === "wide";
	const url = at("cta", 6);
	const l = sp(g, 789, 13, 160);
	const u = sp(g, url - 3, 11, 190);
	const b = sp(g, url + 26, 14, 160);
	const pos = wide
		? [
				[-520, 170, -9],
				[1130, 190, 8],
				[-560, 890, 7],
				[1150, 900, -8],
				[-390, 540, 4],
				[1000, 550, -4],
			]
		: [
				[-40, 130, -10],
				[670, 100, 9],
				[-130, 1200, 8],
				[720, 1220, -8],
				[280, 1400, 3],
				[290, -50, -3],
			];
	return (
		<AbsoluteFill>
			<div style={{ ...abs(-460, -300, 2000, 2000), borderRadius: 9999, background: "radial-gradient(circle, rgba(116,18,214,.85), rgba(95,6,245,.22) 45%, transparent 68%)", transform: `scale(${tw(g, 794, 820, 0.5, 1) + 0.03 * Math.sin(g / 20)})` }} />
			{pos.map(([x, y, r], i) => {
				const p = sp(g, 788 + i * 2, 15, 110);
				return (
					<div key={i} style={{ ...abs(x, y), transform: `translate(${(x - 310) * (1 - p) * 2.2}px, ${(y - 570) * (1 - p) * 2.2 + 7 * Math.sin(g / 24 + i)}px) rotate(${r}deg)`, opacity: 0.8 * Math.min(1, p) }}>
						<ClipCard i={i} w={470} t={g + i * 17} meta={false} />
					</div>
				);
			})}
			<div style={{ ...abs(0, 440, 1080), display: "flex", justifyContent: "center", alignItems: "center", gap: 24, fontSize: 104, fontWeight: 850, letterSpacing: "-0.05em", transform: `scale(${0.6 + 0.4 * l})`, opacity: Math.min(1, l * 1.5), textShadow: "0 6px 40px rgba(0,0,0,.6)" }}>
				<Logo size={124} />
				Clipify
			</div>
			<div style={{ ...abs(0, 585, 1080), ...H, fontSize: 138, textShadow: "0 6px 40px rgba(0,0,0,.6)", ...rise(g, at("cta", 0) - 3) }}>
				Watch your
				<br />
				2026 recap
			</div>
			<div style={{ ...abs(0, 905, 1080), display: "flex", justifyContent: "center" }}>
				<div style={{ background: "#fff", color: C.accent, borderRadius: 999, padding: "28px 58px", fontSize: 96, fontWeight: 850, letterSpacing: "-0.04em", lineHeight: 1.05, transform: `scale(${g >= url - 3 ? 0.6 + 0.4 * u : 0})`, boxShadow: "0 30px 80px rgba(0,0,0,.45)" }}>clipify.us/recap</div>
			</div>
			<div style={{ ...abs(0, 1085, 1080), textAlign: "center", fontSize: 54, fontWeight: 750, opacity: b, transform: `translateY(${(1 - b) * 30}px)`, textShadow: "0 4px 24px #000" }}>Free. Just log in with Twitch.</div>
		</AbsoluteFill>
	);
};
