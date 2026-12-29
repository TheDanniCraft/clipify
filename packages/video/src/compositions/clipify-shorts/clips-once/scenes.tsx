import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { abs, Chat, Check, ClipCard, Eye, Logo, Overlay, Scissors, Stream, Tap, Twitch } from "../shared/ui";
import { CLIPS, ClipArt } from "../shared/ClipArt";
import { at, SHOTS } from "./timeline";
import { useFmt } from "../shared/format";
import { C, inn, inout, sp, tw } from "../shared/lib";
type SId = keyof typeof SHOTS;
/** Global frame, so every action can be pinned to a spoken word. */
const useG = (id: SId) => useCurrentFrame() + SHOTS[id][0];
/** Seconds added to step 2 and the export line push the later scenes back. */
const D1 = 36,
	D2 = 54;
const H: React.CSSProperties = { fontWeight: 850, letterSpacing: "-0.045em", lineHeight: 1.02, textAlign: "center" };
const SW = 960,
	SX = 60; // stream window

export const Hook: React.FC = () => {
	const wide = useFmt() === "wide";
	const g = useG("hook");
	const push = tw(g, 0, 66, 1, 1.05, (x) => x);
	const exit = tw(g, 57, 66, 0, 1, inn);
	const ws = ["Are", "you", "only", "using", "your", "clips"];
	const once = at("hook", 6);
	const o = sp(g, once - 2, 10, 220);
	return (
		<AbsoluteFill style={{ transform: `translateY(${-exit * 260}px)`, opacity: 1 - exit }}>
			<div style={{ ...(wide ? abs(-971, 410, 930) : abs(50, 215, 980)), ...H, fontSize: 122 }}>
				{ws.map((w, i) => (
					<React.Fragment key={i}>
						<span style={{ display: "inline-block", opacity: i < 3 ? 1 : tw(g, at("hook", i) - 3, at("hook", i) + 2, 0.28, 1) }}>{w}</span>
						{i === 2 ? <br /> : " "}
					</React.Fragment>
				))}
			</div>
			<div style={{ ...(wide ? abs(-971, 670, 930) : abs(50, 470, 980)), ...H, fontSize: 250, color: C.a3, transform: `scale(${0.5 + 0.5 * o}) rotate(${-3 * o}deg)`, opacity: Math.min(1, o * 1.6) }}>once?</div>
			<div style={{ ...abs(120, wide ? 350 : 800), transform: `perspective(1600px) rotateX(${8 - 6 * tw(g, 0, 50)}deg) rotateZ(${-2 + tw(g, 0, 60) * 1.4}deg) scale(${push})` }}>
				<ClipCard i={0} w={840} t={g + 20} />
			</div>
		</AbsoluteFill>
	);
};

const HYPE: [number, string, string][] = [
	[84, "mossyfox", "CLIP THAT!!"],
	[103, "tiny_waffle", "NO WAYYY 😂"],
	[116, "zapfruit", "he did NOT just do that"],
	[124, "noodlebyte", "LETS GOOO 🔥🔥"],
	[131, "lunarbagel", "W STREAMER"],
	[138, "pixelmango", "saving this forever"],
];
export const Clip: React.FC = () => {
	const g = useG("clip");
	const e = tw(g, 64, 82);
	const click = at("clip", 2) + 1;
	const fl = tw(g, click, click + 9, 0.9, 0);
	const hit = g >= click ? sp(g, click, 9, 260) : 0;
	const views = Math.round(tw(g, click + 10, 158, 1, 1248, inout));
	return (
		<AbsoluteFill>
			<div style={{ ...abs(SX, 190), transform: `translateY(${(1 - e) * 500}px) scale(${1 + 0.02 * hit})` }}>
				<Stream w={SW} viewers={214}>
					<ClipArt i={0} t={g + 20} />
					<div style={{ position: "absolute", inset: 0, background: "#fff", opacity: g >= click ? fl : 0 }} />
					<div style={{ position: "absolute", right: 24, bottom: 24, display: "flex", gap: 14, alignItems: "center", background: g >= click ? C.green : C.accent, borderRadius: 999, padding: "16px 34px", fontSize: 44, fontWeight: 800, transform: `scale(${g >= click ? 1 + 0.12 * Math.sin(Math.min(1, hit) * Math.PI) : 1})` }}>
						{g >= click ? <Check size={48} p={tw(g, click, click + 9)} /> : <Scissors size={46} />}
						{g >= click ? "Clipped" : "Clip it"}
					</div>
				</Stream>
			</div>
			<Tap f={g} at={click} x={890} y={660} />
			<div style={{ ...abs(SX, 868), opacity: e }}>
				<Chat f={g} msgs={HYPE} w={960} rows={4} size={42} />
			</div>
			{g > click + 8 ? (
				<div style={{ position: "absolute", right: 60, top: 92, transformOrigin: "100% 100%", transform: `scale(${sp(g, click + 8, 12, 200)})`, display: "flex", gap: 14, background: C.s2, borderRadius: 99, padding: "12px 30px", fontSize: 44, fontWeight: 800, alignItems: "center", fontVariantNumeric: "tabular-nums" }}>
					<Eye size={46} color={C.a3} />
					{views.toLocaleString("en-US")} {views === 1 ? "view" : "views"}
				</div>
			) : null}
		</AbsoluteFill>
	);
};

export const Buried: React.FC = () => {
	const g = useG("buried");
	const day = Math.min(7, 1 + Math.floor(tw(g, 164, 186, 0, 6.99, (x) => x)));
	const nob = at("buried", 3);
	const gray = tw(g, 170, 192);
	const e = tw(g, 160, 172);
	const pile = [
		[150, 0, -9, 1],
		[330, 26, 7, 2],
		[70, 60, 4, 3],
		[380, 78, -6, 4],
		[210, 96, 3, 5],
		[40, 128, -5, 2],
		[360, 140, 5, 1],
	];
	return (
		<AbsoluteFill>
			<div style={{ ...abs(170, 530), transform: `translateY(${tw(g, 176, 240, 0, 90, inout)}px) rotate(${tw(g, 170, 230, 0, -3)}deg)` }}>
				<ClipCard i={0} w={740} t={186} gray={gray} />
			</div>
			{pile.map(([x, y, r, i], j) => {
				const st = 178 + j * 7 - j * j * 0.25;
				const p = tw(g, st, st + 13, 0, 1, inn);
				const b = g > st + 13 ? Math.sin(Math.min(1, (g - st - 13) / 8) * Math.PI) * -12 : 0;
				return p > 0 ? (
					<div key={j} style={{ ...abs(x, 700 + y), transform: `translateY(${(1 - p) * -1300 + b}px) rotate(${r + (1 - p) * 22}deg)` }}>
						<ClipCard i={i} w={640} t={j * 30} gray={1} />
					</div>
				) : null;
			})}
			<div style={{ ...abs(-2000, 1120, 5000, 1400), background: `linear-gradient(180deg, transparent, ${C.bg} 208px)`, opacity: tw(g, 186, 226) }} />
			<div style={{ ...abs(0, 190, 1080), ...H, fontSize: 170, opacity: e, textShadow: "0 6px 40px rgba(0,0,0,.9)" }}>
				Day <span style={{ color: day === 7 ? C.a3 : "#fff", display: "inline-block", transform: `scale(${1 + 0.12 * tw(g, 186, 200, 1, 0)})` }}>{day}</span>
			</div>
			<div style={{ ...abs(0, 380, 1080), textAlign: "center", display: "flex", justifyContent: "center", gap: 16, alignItems: "center", fontSize: 50, fontWeight: 700, color: C.muted, opacity: tw(g, nob - 4, nob + 6) }}>
				<Eye size={54} color={C.muted} />0 views today
			</div>
		</AbsoluteFill>
	);
};

const BORED: [number, string, string][] = [
	[276, "mossyfox", "hello?"],
	[296, "zapfruit", "..."],
	[316, "tiny_waffle", "brb too lol 👋"],
	[340, "zapfruit", "*left the chat*"],
];
export const BrbStatic: React.FC<{ g: number; p?: number }> = ({ g }) => (
	<div style={{ position: "absolute", inset: 0, background: "#17151f", display: "grid", placeItems: "center" }}>
		<div style={{ textAlign: "center" }}>
			<div style={{ fontSize: 84, fontWeight: 800, letterSpacing: "-0.03em" }}>Be right back</div>
			<div style={{ fontSize: 56, color: C.muted, marginTop: 12, fontVariantNumeric: "tabular-nums" }}>
				0{Math.floor((299 - Math.floor((g - 250) / 30)) / 60)}:{String((299 - Math.floor((g - 250) / 30)) % 60).padStart(2, "0")}
			</div>
		</div>
	</div>
);
export const Brb: React.FC = () => {
	const g = useG("brb");
	const e = tw(g, 250, 262);
	const slow = tw(g, 262, 366, 1, 1.045, (x) => x);
	const viewers = Math.round(tw(g, 285, 362, 214, 171, (x) => x));
	return (
		<AbsoluteFill style={{ opacity: e }}>
			<div style={{ ...abs(SX, 300), transform: `scale(${slow})` }}>
				<Stream w={SW} viewers={viewers}>
					<BrbStatic g={g} />
				</Stream>
			</div>
			<div style={{ ...abs(SX, 236, SW), textAlign: "right", fontSize: 32, fontWeight: 600, color: C.muted }}>Example stream</div>
			<div style={abs(SX + 40, 985)}>
				<Chat f={g} msgs={BORED} w={900} rows={3} size={44} />
			</div>
		</AbsoluteFill>
	);
};

export const Intro: React.FC = () => {
	const tall = useFmt() === "tall";
	const g = useG("intro");
	const logo = at("intro", 2) - 5;
	const turns = at("intro", 5);
	const br = at("intro", 12);
	const plays = at("intro", 15);
	const l = sp(g, logo, 12, 170);
	const up = tw(g, turns - 6, turns + 12, 0, 1, inout);
	const st = tw(g, br - 8, br + 10);
	const on = g >= plays - 4;
	const bw = tw(g, logo - 2, logo + 16);
	return (
		<AbsoluteFill>
			<div style={{ ...abs(540 - 1100, 700 - 1100, 2200, 2200), borderRadius: 9999, background: `radial-gradient(circle, rgba(95,6,245,.75), rgba(95,6,245,.18) 45%, transparent 68%)`, transform: `scale(${bw})`, opacity: 1 - up * 0.45 }} />
			<div style={{ ...abs(0, 520 - up * 372, 1080), display: "flex", flexDirection: up > 0.5 ? "row" : "row", justifyContent: "center", alignItems: "center", gap: 30, transform: `scale(${(0.4 + 0.6 * l) * (1 - up * 0.42)})`, opacity: Math.min(1, l * 2) }}>
				<Logo size={230} />
				<div style={{ fontSize: 210, fontWeight: 850, letterSpacing: "-0.055em", lineHeight: 1 }}>Clipify</div>
			</div>
			{st > 0 ? (
				<div style={{ ...abs(SX, 420), transform: `translateY(${(1 - st) * 260}px)`, opacity: st }}>
					<Stream w={SW} viewers={214} glow={tw(g, plays - 4, plays + 14)}>
						<BrbStatic g={250} />
						{on ? (
							<div style={{ position: "absolute", inset: 0, clipPath: `circle(${tw(g, plays - 4, plays + 14, 0, 125)}% at 50% 50%)` }}>
								<ClipArt i={0} t={g} />
								<Overlay i={0} w={SW - 28} p={tw(g, plays, plays + 160, 0.02, 0.7, (x) => x)} show={sp(g, plays + 8, 15, 140)} />
							</div>
						) : null}
					</Stream>
				</div>
			) : null}
			{[3, 1, 5, 2, 4, 0].map((i, j) => {
				const s0 = turns + 2 + j * 4;
				const p = sp(g, s0, 15, 130);
				const col = j % 2,
					row = Math.floor(j / 2);
				const tx = 70 + col * 480,
					ty = 400 + row * 292;
				const q = tw(g, br - 4 + j * 1.6, br + 10 + j * 1.6, 0, 1, inout);
				if (g < s0 || q >= 1) return null;
				const x = tx + (330 - tx) * q,
					y = ty + (560 - ty) * q;
				return (
					<div key={i} style={{ ...abs(x, y), transform: `translate(${(1 - p) * (col ? 700 : -700)}px, ${(1 - p) * 300}px) rotate(${(1 - p) * (col ? 24 : -24)}deg) scale(${1 - q * 0.75})`, opacity: (1 - Math.max(0, q - 0.7) * 3) * (tall ? 1 : Math.min(1, p * 1.4)) }}>
						<ClipCard i={i} w={460} t={g + i * 11} gray={1 - tw(g, s0 + 8, s0 + 18)} meta={false} />
					</div>
				);
			})}
		</AbsoluteFill>
	);
};

const Step: React.FC<{ n: number; title: string; g: number; a: number; b: number; children: React.ReactNode }> = ({ n, title, g, a, b, children }) => {
	const tall = useFmt() === "tall";
	const p = tw(g, a - 5, a + 9);
	const q = tw(g, b - 7, b + 3, 0, 1, inout);
	if (g < a - 5 || g > b + 3) return null;
	return (
		<AbsoluteFill style={tall ? { transform: `translateX(${(1 - p) * 1080 - q * 1080}px)` } : { transform: `translateX(${(1 - p) * 260 - q * 260}px)`, opacity: tw(g, a - 5, a + 1) * tw(g, b - 4, b + 2, 1, 0) }}>
			<div style={{ ...abs(60, 230), width: 128, height: 128, borderRadius: 99, background: C.accent, display: "grid", placeItems: "center", fontSize: 78, fontWeight: 850 }}>{n}</div>
			<div style={{ ...abs(222, 240), fontSize: 100, fontWeight: 850, letterSpacing: "-0.045em", lineHeight: "110px", whiteSpace: "nowrap" }}>{title}</div>
			{children}
		</AbsoluteFill>
	);
};
const panel: React.CSSProperties = { background: C.surface, borderRadius: 44, boxShadow: "0 40px 100px rgba(0,0,0,.6), inset 0 0 0 3px #333" };
/** Example clips, most viewed first, as the automatic source sorts them. */
const PICKS: [number, string][] = [
	[0, "1,248"],
	[4, "964"],
	[1, "731"],
	[5, "587"],
];
export const Steps: React.FC = () => {
	const g = useG("steps");
	const c1 = at("s1", 1) + 9;
	const b1 = at("s2", 0) - 6;
	const b2 = at("s3", 0) - 6;
	const done = g >= c1;
	const auto = at("s2", 1);
	const paste = at("s3", 2);
	const url = "clipify.us/overlay/…";
	const add = paste + 27;
	return (
		<AbsoluteFill>
			<div style={{ ...abs(60, 160, 960, 12), borderRadius: 9, background: C.s2 }}>
				<div style={{ height: 12, borderRadius: 9, background: C.a2, width: `${tw(g, 556, 572, 0, 33, inout) + tw(g, b1, b1 + 14, 0, 33, inout) + tw(g, b2, b2 + 14, 0, 34, inout)}%` }} />
			</div>
			<Step n={1} title='Connect' g={g} a={552} b={b1}>
				<div style={{ ...panel, ...abs(60, 460, 960, 700), display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 70 }}>
					<div style={{ display: "flex", alignItems: "center", gap: 44 }}>
						<div style={{ width: 210, height: 210, borderRadius: 54, background: "#9146FF", display: "grid", placeItems: "center" }}>
							<Twitch size={130} />
						</div>
						<div style={{ width: 170, height: 14, borderRadius: 9, background: C.s3, overflow: "hidden" }}>
							<div style={{ width: `${tw(g, c1, c1 + 10) * 100}%`, height: "100%", background: C.green }} />
						</div>
						<div style={{ width: 210, height: 210, borderRadius: 54, background: C.s2, display: "grid", placeItems: "center" }}>
							<Logo size={140} />
						</div>
					</div>
					<div style={{ background: done ? C.green : C.accent, color: done ? "#0b1f14" : "#fff", borderRadius: 999, padding: "34px 64px", fontSize: 58, fontWeight: 800, display: "flex", gap: 22, alignItems: "center", transform: `scale(${done ? 1 + 0.08 * Math.sin(Math.min(1, tw(g, c1, c1 + 9)) * Math.PI) : 1})` }}>
						{done ? <Check size={64} p={tw(g, c1, c1 + 9)} color='#0b1f14' /> : <Twitch size={60} />}
						{done ? "Connected" : "Sign in with Twitch"}
					</div>
				</div>
				<Tap f={g} at={c1} x={640} y={985} />
			</Step>
			<Step n={2} title='Picked for you' g={g} a={b1 + 1} b={b2}>
				<div style={{ ...panel, ...abs(60, 410, 960, 852), padding: "34px 36px" }}>
					<div style={{ height: 108, borderRadius: 26, background: C.s2, boxShadow: `inset 0 0 0 4px ${g >= auto ? C.a2 : "#3a3a3a"}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 32px", fontSize: 46, fontWeight: 750, position: "relative", overflow: "hidden" }}>
						<div style={{ position: "absolute", inset: 0, background: C.a2, opacity: g >= auto ? tw(g, auto, auto + 12, 0.5, 0) : 0 }} />
						<span>Top Clips - Last 30 Days</span>
						<svg width='48' height='48' viewBox='0 0 24 24' fill='none' stroke={C.muted} strokeWidth='2.6' strokeLinecap='round' strokeLinejoin='round'>
							<path d='M6 9l6 6 6-6' />
						</svg>
					</div>
					<div style={{ position: "relative", marginTop: 22, height: 654 }}>
						{PICKS.map(([i], j) => (
							<div key={"slot" + i} style={{ ...abs(0, j * 164, 888, 150), borderRadius: 26, boxShadow: "inset 0 0 0 3px #2a2a2a" }} />
						))}
						{PICKS.map(([i, v], j) => {
							const c = auto + 5 + j * 5;
							const k = sp(g, c, 15, 170);
							if (g < c) return null;
							const f = tw(g, c + 2, c + 16, 0.45, 0);
							return (
								<div key={i} style={{ ...abs(0, j * 164, 888, 150), display: "flex", gap: 26, alignItems: "center", padding: "0 24px 0 16px", borderRadius: 26, boxShadow: `inset 0 0 0 3px ${C.a2}`, background: `linear-gradient(rgba(95,6,245,${0.16 + f}), rgba(95,6,245,${0.16 + f})), ${C.surface}`, transform: `translateY(${(1 - k) * 220}px) scale(${0.85 + 0.15 * k})`, opacity: Math.min(1, k * 2) }}>
									<div style={{ width: 210, height: 118, flexShrink: 0, borderRadius: 14, overflow: "hidden" }}>
										<ClipArt i={i} t={g + i * 9} />
									</div>
									<div>
										<div style={{ fontSize: 46, fontWeight: 750, whiteSpace: "nowrap" }}>{CLIPS[i].title}</div>
										<div style={{ fontSize: 36, color: C.muted }}>{v} views</div>
									</div>
									<div style={{ marginLeft: "auto", width: 62, height: 62, flexShrink: 0, borderRadius: 99, background: C.accent, display: "grid", placeItems: "center" }}>
										<Check size={44} p={tw(g, c + 4, c + 12)} />
									</div>
								</div>
							);
						})}
					</div>
				</div>
				<Tap f={g} at={auto} x={860} y={490} />
			</Step>
			<Step n={3} title='Paste one link' g={g} a={b2 + 1} b={999}>
				<div style={{ ...panel, ...abs(60, 460, 960, 640), padding: 48 }}>
					<div style={{ fontSize: 54, fontWeight: 800 }}>Add browser source</div>
					<div style={{ fontSize: 40, color: C.muted, marginTop: 8 }}>in OBS or Streamlabs</div>
					<div style={{ fontSize: 40, fontWeight: 650, marginTop: 58 }}>URL</div>
					<div style={{ marginTop: 14, height: 124, borderRadius: 26, background: C.s2, boxShadow: `inset 0 0 0 4px ${g >= paste ? C.a2 : "#3a3a3a"}`, display: "flex", alignItems: "center", padding: "0 34px", fontSize: 54, fontWeight: 700, position: "relative", overflow: "hidden" }}>
						<div style={{ position: "absolute", inset: 0, background: C.a2, opacity: g >= paste ? tw(g, paste, paste + 12, 0.55, 0) : 0 }} />
						{g >= paste ? url : <span style={{ width: 5, height: 62, background: Math.floor(g / 8) % 2 ? "#fff" : "transparent" }} />}
					</div>
					<div style={{ marginTop: 54, marginLeft: "auto", width: 330, height: 116, borderRadius: 999, background: g >= add ? C.green : C.accent, color: g >= add ? "#0b1f14" : "#fff", display: "flex", alignItems: "center", justifyContent: "center", gap: 16, fontSize: 52, fontWeight: 800 }}>
						{g >= add ? (
							<>
								<Check size={58} p={tw(g, add, add + 8)} color='#0b1f14' />
								Added
							</>
						) : (
							"Add"
						)}
					</div>
				</div>
				<Tap f={g} at={add} x={820} y={975} />
			</Step>
		</AbsoluteFill>
	);
};

const HAPPY: [number, string, string][] = [
	[790, "mossyfox", "I REMEMBER THIS 😂"],
	[812, "tiny_waffle", "best clip ever"],
	[830, "noodlebyte", "this was INSANE"],
	[848, "zapfruit", "ok I am staying"],
	[866, "lunarbagel", "more clips more clips"],
];
export const Live: React.FC = () => {
	const g = useG("live") - D1;
	const cuts = [756, 792, 826, 860];
	const order = [0, 5, 4, 1];
	let k = 0;
	cuts.forEach((c, i) => {
		if (g >= c) k = i;
	});
	const i = order[k];
	const e = tw(g, 754, 770);
	const mug = sp(g, at("live", 4) - D1 - 8, 13, 130);
	return (
		<AbsoluteFill>
			<div style={{ ...abs(SX, 200), transform: `translateY(${(1 - e) * 300}px) scale(${tw(g, 756, 894, 1, 1.03, (x) => x)})`, opacity: e }}>
				<Stream w={SW} viewers={214 + Math.round(tw(g, 800, 890, 0, 9, (x) => x))} glow={0.9}>
					<div style={{ position: "absolute", inset: 0 }}>
						<ClipArt i={i} t={g} />
					</div>
					{k > 0 ? (
						<div style={{ position: "absolute", inset: 0, transform: `translateX(${-tw(g, cuts[k], cuts[k] + 9, 0, 101, inout)}%)` }}>
							<ClipArt i={order[k - 1]} t={g} />
						</div>
					) : null}
					<Overlay i={i} w={SW - 28} p={tw(g, cuts[k], cuts[k] + 38, 0.03, 1, (x) => x)} />
				</Stream>
			</div>
			<div style={{ ...abs(SX, 136, SW), textAlign: "right", fontSize: 32, fontWeight: 600, color: C.muted }}>Example stream</div>
			<div style={abs(SX, 905)}>
				<Chat f={g} msgs={HAPPY} w={760} rows={4} size={42} />
			</div>
			<svg viewBox='0 0 200 260' width='270' height='350' style={{ ...abs(765, 890), transform: `translateY(${(1 - mug) * 420}px)`, opacity: Math.min(1, mug * 1.5) }}>
				{[0, 1, 2].map((j) => (
					<path key={j} d={`M${62 + j * 28} 92 q${10 * Math.sin(g / 9 + j)} -20 0 -38 t0 -36`} stroke='#fff' strokeWidth='7' strokeLinecap='round' fill='none' opacity={0.35 + 0.2 * Math.sin(g / 11 + j * 2)} />
				))}
				<path d='M148 132 h14 a28 28 0 0 1 0 62 h-14' stroke={C.a2} strokeWidth='16' fill='none' />
				<path d='M30 112 H150 V206 a26 26 0 0 1 -26 26 H56 a26 26 0 0 1 -26 -26Z' fill={C.accent} />
				<ellipse cx='90' cy='112' rx='60' ry='13' fill='#7a4a2b' stroke='#7C4DFF' strokeWidth='6' />
				<path d='M78 148 L112 168 L78 188Z' fill='#fff' stroke='#fff' strokeWidth='6' strokeLinejoin='round' />
			</svg>
		</AbsoluteFill>
	);
};

// Logo shapes: Tabler Icons (MIT), the set Clipify already uses.
const SOCIAL = [
	{ name: "YouTube", x: 50, y: 330, bg: "#FF0033", d: "M18 3a5 5 0 0 1 5 5v8a5 5 0 0 1 -5 5h-12a5 5 0 0 1 -5 -5v-8a5 5 0 0 1 5 -5zm-9 6v6a1 1 0 0 0 1.514 .857l5 -3a1 1 0 0 0 0 -1.714l-5 -3a1 1 0 0 0 -1.514 .857z" },
	{ name: "TikTok", x: 830, y: 400, bg: "#010101", d: "M16.083 2h-4.083a1 1 0 0 0 -1 1v11.5a1.5 1.5 0 1 1 -2.519 -1.1l.12 -.1a1 1 0 0 0 .399 -.8v-4.326a1 1 0 0 0 -1.23 -.974a7.5 7.5 0 0 0 1.73 14.8l.243 -.005a7.5 7.5 0 0 0 7.257 -7.495v-2.7l.311 .153c1.122 .53 2.333 .868 3.59 .993a1 1 0 0 0 1.099 -.996v-4.033a1 1 0 0 0 -.834 -.986a5.005 5.005 0 0 1 -4.097 -4.096a1 1 0 0 0 -.986 -.835z" },
	{ name: "Instagram", x: 50, y: 720, bg: "linear-gradient(45deg,#FFB13D,#F5285B 50%,#9B36D9)", d: "M16 3a5 5 0 0 1 5 5v8a5 5 0 0 1 -5 5h-8a5 5 0 0 1 -5 -5v-8a5 5 0 0 1 5 -5zm-4 5a4 4 0 0 0 -3.995 3.8l-.005 .2a4 4 0 1 0 4 -4m4.5 -1.5a1 1 0 0 0 -.993 .883l-.007 .127a1 1 0 0 0 1.993 .117l.007 -.127a1 1 0 0 0 -1 -1" },
	{
		name: "Discord",
		x: 830,
		y: 790,
		bg: "#5865F2",
		d: "M14.983 3l.123 .006c2.014 .214 3.527 .672 4.966 1.673a1 1 0 0 1 .371 .488c1.876 5.315 2.373 9.987 1.451 12.28c-1.003 2.005 -2.606 3.553 -4.394 3.553c-.732 0 -1.693 -.968 -2.328 -2.045a21.512 21.512 0 0 0 2.103 -.493a1 1 0 1 0 -.55 -1.924c-3.32 .95 -6.13 .95 -9.45 0a1 1 0 0 0 -.55 1.924c.717 .204 1.416 .37 2.103 .494c-.635 1.075 -1.596 2.044 -2.328 2.044c-1.788 0 -3.391 -1.548 -4.428 -3.629c-.888 -2.217 -.39 -6.89 1.485 -12.204a1 1 0 0 1 .371 -.488c1.439 -1.001 2.952 -1.459 4.966 -1.673a1 1 0 0 1 .935 .435l.063 .107l.651 1.285l.137 -.016a12.97 12.97 0 0 1 2.643 0l.134 .016l.65 -1.284a1 1 0 0 1 .754 -.54l.122 -.009zm-5.983 7a2 2 0 0 0 -1.977 1.697l-.018 .154l-.005 .149l.005 .15a2 2 0 1 0 1.995 -2.15zm6 0a2 2 0 0 0 -1.977 1.697l-.018 .154l-.005 .149l.005 .15a2 2 0 1 0 1.995 -2.15z",
	},
];
export const More: React.FC = () => {
	const g = useG("more") - D1;
	const gal = at("more", 3) - D1 - 5;
	const ex = at("more", 13) - D1 - 4;
	const e = tw(g, 892, 904);
	const so = at("more", 16) - D1 - 4;
	const q = tw(g, ex, ex + 16, 0, 1, inout);
	const ph = sp(g, ex + 3, 14, 130);
	return (
		<AbsoluteFill>
			<div style={{ ...abs(60, 250, 960, 960), ...panel, overflow: "hidden", transform: `translateY(${(1 - e) * 900}px) translateX(${-q * 230}px) scale(${1 - q * 0.22}) rotate(${-q * 4}deg)`, opacity: (1 - q * 0.62) * (1 - 0.75 * tw(g, so - 6, so + 8)) }}>
				<div style={{ height: 104, background: C.s2, display: "flex", alignItems: "center", gap: 16, padding: "0 32px" }}>
					{["#ff5f57", "#febc2e", "#28c840"].map((c) => (
						<div key={c} style={{ width: 26, height: 26, borderRadius: 99, background: c }} />
					))}
					<div style={{ marginLeft: 22, flex: 1, height: 62, borderRadius: 99, background: C.bg, fontSize: 38, color: C.muted, display: "flex", alignItems: "center", paddingLeft: 32 }}>novaplays.example</div>
				</div>
				<div style={{ padding: "36px 36px 0", fontSize: 62, fontWeight: 850, letterSpacing: "-0.03em" }}>My best moments</div>
				<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, padding: "28px 36px" }}>
					{[0, 4, 5, 1].map((i, j) => {
						const p = sp(g, gal - 4 + j * 5, 13, 170);
						return (
							<div key={i} style={{ transform: `scale(${g < gal - 4 + j * 5 ? 0 : p})` }}>
								<ClipCard i={i} w={432} t={g + j * 13} />
							</div>
						);
					})}
				</div>
			</div>
			{g >= ex + 3 ? (
				<div style={{ ...abs(290, 215, 500, 1010), borderRadius: 74, background: "#000", padding: 16, boxShadow: `0 50px 120px rgba(0,0,0,.75), 0 0 110px rgba(124,77,255,.5), inset 0 0 0 5px #4a4a52`, transform: `translateX(${(1 - ph) * 800}px) rotate(${(1 - ph) * 18 + 3}deg)` }}>
					<div style={{ position: "relative", width: "100%", height: "100%", borderRadius: 60, overflow: "hidden", background: C.deep }}>
						<div style={{ position: "absolute", inset: 0 }}>
							<ClipArt i={0} t={g} />
						</div>
						<div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 300, background: "linear-gradient(rgba(0,0,0,.6), transparent)" }} />
						<div style={{ position: "absolute", left: 40, top: 56, fontSize: 56, fontWeight: 800, lineHeight: 1.08 }}>
							Last lap
							<br />
							overtake
						</div>
						<div style={{ position: "absolute", right: 26, bottom: 70, width: 92, height: 92, borderRadius: 99, background: C.accent, display: "grid", placeItems: "center", transform: `scale(${g < ex + 22 ? 0 : sp(g, ex + 22, 11, 220)})` }}>
							<Check size={62} p={tw(g, ex + 22, ex + 30)} />
						</div>
						<div style={{ position: "absolute", left: 0, bottom: 0, height: 12, width: `${tw(g, ex, 1066, 0, 90, (x) => x)}%`, background: C.a3 }} />
					</div>
				</div>
			) : null}
			{/* YouTube and Discord work today; TikTok and Instagram are planned (client decision, 2026-12-29). */}
			{SOCIAL.map(({ name, x, y, bg, d }, j) => {
				const st = so + j * 5;
				if (g < st) return null;
				const p = sp(g, st, 11, 190);
				return (
					<div key={name} style={{ ...abs(x, y, 200), textAlign: "center", transform: `translateY(${6 * Math.sin(g / 16 + j * 1.7)}px) scale(${p}) rotate(${(j % 2 ? 1 : -1) * 4}deg)` }}>
						<div style={{ width: 176, height: 176, margin: "0 auto", borderRadius: 46, background: bg, display: "grid", placeItems: "center", boxShadow: "0 26px 60px rgba(0,0,0,.6), inset 0 0 0 3px rgba(255,255,255,.16)" }}>
							<svg width='112' height='112' viewBox='0 0 24 24' fill='#fff'>
								<path fillRule='evenodd' d={d} />
							</svg>
						</div>
						<div style={{ fontSize: 36, fontWeight: 750, marginTop: 14, textShadow: "0 3px 14px #000" }}>{name}</div>
					</div>
				);
			})}
		</AbsoluteFill>
	);
};

export const Cta: React.FC = () => {
	const g = useG("cta") - D2;
	const start = at("cta", 7) - D2;
	const url = at("cta", 10) - D2;
	const h = tw(g, start - 9, start + 1, 0, 1, inn);
	const l = sp(g, start - 2, 13, 160);
	const b = sp(g, start + 6, 13, 170);
	const u = sp(g, url - 3, 11, 190);
	const wide = useFmt() === "wide";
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
				[-40, 150, -10],
				[670, 120, 9],
				[-130, 1090, 8],
				[720, 1120, -8],
				[280, 1330, 3],
				[290, -40, -3],
			];
	return (
		<AbsoluteFill>
			<div style={{ ...abs(540 - 1000, 700 - 1000, 2000, 2000), borderRadius: 9999, background: "radial-gradient(circle, rgba(95,6,245,.8), rgba(95,6,245,.2) 45%, transparent 68%)", transform: `scale(${tw(g, 1048, 1075, 0.5, 1) + 0.03 * Math.sin(g / 20)})` }} />
			{pos.map(([x, y, r], i) => {
				const p = sp(g, start - 6 + i * 2, 15, 110);
				if (g < start - 6 + i * 2) return null;
				const dx = x + 230 - 540,
					dy = y + 130 - 700;
				return (
					<div key={i} style={{ ...abs(x, y), transform: `translate(${dx * (1 - p) * 2.2}px, ${dy * (1 - p) * 2.2 + 7 * Math.sin(g / 24 + i)}px) rotate(${r}deg)`, opacity: 0.8 * Math.min(1, p) }}>
						<ClipCard i={i} w={470} t={g + i * 17} meta={false} />
					</div>
				);
			})}
			<div style={{ ...abs(40, 470, 1000), ...H, fontSize: 142, opacity: 1 - h, transform: `scale(${1 + h * 0.25})` }}>
				{["Stop using", "your clips"].map((t, i) => (
					<div key={i} style={{ opacity: tw(g, at("cta", 1 + i * 2) - D2 - 4, at("cta", 1 + i * 2) - D2 + 3), transform: `translateY(${(1 - tw(g, at("cta", 1 + i * 2) - D2 - 4, at("cta", 1 + i * 2) - D2 + 9)) * 50}px)` }}>
						{t}
					</div>
				))}
				<div style={{ fontSize: 172, marginTop: 18, color: "#C9B5FF", transform: `scale(${sp(g, at("cta", 5) - D2 - 3, 10, 220)}) rotate(-3deg)`, opacity: g >= at("cta", 5) - D2 - 3 ? 1 : 0 }}>just once.</div>
			</div>
			{g >= start - 2 ? (
				<>
					<div style={{ ...abs(0, 505, 1080), display: "flex", justifyContent: "center", alignItems: "center", gap: 26, transform: `scale(${0.6 + 0.4 * l})`, opacity: Math.min(1, l * 1.5) }}>
						<Logo size={210} />
						<div style={{ fontSize: 196, fontWeight: 850, letterSpacing: "-0.055em", lineHeight: 1 }}>Clipify</div>
					</div>
					<div style={{ ...abs(0, 765, 1080), display: "flex", justifyContent: "center" }}>
						<div style={{ background: "#fff", color: C.accent, borderRadius: 999, padding: "30px 66px", fontSize: 104, fontWeight: 850, letterSpacing: "-0.04em", lineHeight: 1.05, transform: `scale(${g >= url - 3 ? 0.6 + 0.4 * u : 0})`, boxShadow: "0 30px 80px rgba(0,0,0,.45)" }}>clipify.us</div>
					</div>
					<div style={{ ...abs(0, 975, 1080), textAlign: "center", fontSize: 56, fontWeight: 750, opacity: b, transform: `translateY(${(1 - b) * 30}px)`, textShadow: "0 4px 24px rgba(0,0,0,.8)" }}>Start free. No card required.</div>
				</>
			) : null}
		</AbsoluteFill>
	);
};
