import React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { s } from "../shared/lib";
import { C, sp } from "../shared/lib";
import { useFont } from "../shared/font";
import { stage, useFmt } from "../shared/format";
import { Logo } from "../shared/ui";
import { at, DUR, Id, MUSIC, SHOTS, TOTAL, VO } from "./timeline";
import { Cta, Hook, Intro, Night, Share, Vote, Win, Year } from "./scenes";
import { Face, FoilCard } from "./parts";
const S = { hook: Hook, intro: Intro, year: Year, night: Night, vote: Vote, win: Win, share: Share, cta: Cta };
const IDS = Object.keys(SHOTS) as Id[];
// "|" = new caption page, "*" = keyword. Word order maps 1:1 to the measured word times.
const TXT: [Id, string][] = [
	["intro", "*Clipped *2026 | is here. | Your whole *year | in *Twitch *clips."],
	["year", "See every *clip, | and *everyone | who made one."],
	["night", "Relive your | *biggest *night, | and the moment | *everyone hit clip."],
	["vote", "Then it's *your turn. | Guess who wins | your *viewer *awards."],
	["win", "And meet the *people | who really made | your *year."],
	["share", "Save the *picture, | and *thank your chat."],
];
const PAGES = TXT.flatMap(([id, txt]) => {
	let n = 0;
	const ps = txt.split("|").map((pg) => {
		const words = pg
			.trim()
			.split(/\s+/)
			.map((w) => ({ t: w.replaceAll("*", ""), k: w.startsWith("*"), f: at(id, n++) }));
		return { from: words[0].f, to: 0, hold: 0, words };
	});
	ps.forEach((p, i) => {
		p.to = i < ps.length - 1 ? ps[i + 1].from : Math.min(SHOTS[id][1] - 3, s(VO[id] + DUR[id]) + 14);
		p.hold = i < ps.length - 1 ? p.to : SHOTS[id][1] - 3;
	});
	return ps;
});
const Captions: React.FC<{ wide: boolean }> = ({ wide }) => {
	const f = useCurrentFrame() + 2;
	const p = PAGES.find((x) => f >= x.from && f < (wide ? x.hold : x.to));
	if (!p) return null;
	const e = sp(f, p.from - 2, 16, 260);
	return (
		<AbsoluteFill>
			<div style={{ position: "absolute", display: "flex", alignItems: "center", transform: `scale(${0.88 + 0.12 * e})`, ...(wide ? { top: 0, bottom: 0, left: 90, width: 800, flexWrap: "wrap", alignContent: "center", columnGap: 34, rowGap: 4, transformOrigin: "0 50%" } : { top: 1320, left: 40, right: 40, height: 150, justifyContent: "center", gap: 24 }) }}>
				{p.words.map((w, i) => (
					<span key={i} style={{ fontSize: wide ? 136 : 92, lineHeight: 1.08, fontWeight: 850, letterSpacing: "-0.035em", whiteSpace: "nowrap", color: w.k && f >= w.f ? "#B79BFF" : "#fff", opacity: f >= w.f ? 1 : 0.42, WebkitTextStroke: "14px #101010", paintOrder: "stroke fill" }}>
						{w.t}
					</span>
				))}
			</div>
		</AbsoluteFill>
	);
};
const F = { whoosh: "fs-877978", click: "fs-687107", key: "fs-766639", shutter: "fs-784946", sparkle: "fs-879797", impact: "fs-728515" };
const first = at("vote", 4),
	flip = at("win", 1) - 2;
export const SFX: [number, keyof typeof F, number, number?][] = [
	[at("hook", 3) - 2, "impact", 0.35],
	[66, "whoosh", 0.3],
	[at("intro", 1) - 2, "impact", 0.42],
	[at("intro", 5) - 3, "whoosh", 0.3],
	[192, "whoosh", 0.28],
	[at("year", 7) + 12, "sparkle", 0.35, 60],
	[328, "whoosh", 0.3],
	...[338, 346, 354].map((f) => [f, "shutter", 0.22, 8] as [number, keyof typeof F, number, number]),
	[at("night", 6) - 4, "impact", 0.3],
	...[0, 8, 16].map((d) => [at("night", 7) + d, "shutter", 0.5] as [number, keyof typeof F, number]),
	[450, "whoosh", 0.28],
	...[0, 8, 14, 20].map((d) => [first + d, "click", d ? 0.4 : 0.7] as [number, keyof typeof F, number]),
	[at("vote", 9) + 6, "key", 0.7],
	[flip - 2, "whoosh", 0.35],
	[flip + 13, "impact", 0.4],
	[flip + 14, "sparkle", 0.42],
	[697, "whoosh", 0.32],
	[at("share", 2) + 4, "click", 0.7],
	[at("share", 2) + 7, "sparkle", 0.22, 40],
	[793, "whoosh", 0.32],
	[at("cta", 6) - 3, "impact", 0.32],
	[at("cta", 9), "sparkle", 0.35],
];
const talk = (f: number) => Math.max(...IDS.map((k) => interpolate(f, [s(VO[k]) - 6, s(VO[k]), s(VO[k] + DUR[k]), s(VO[k] + DUR[k]) + 10], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })));
const Bg: React.FC = () => {
	const f = useCurrentFrame();
	return <AbsoluteFill style={{ background: `radial-gradient(1100px 1100px at ${50 + 12 * Math.sin(f / 90)}% ${28 + 6 * Math.cos(f / 70)}%, #35125e 0%, transparent 72%), radial-gradient(1000px 700px at 50% 108%, #210e47 0%, ${C.bg} 100%)` }} />;
};
export const Clipped: React.FC<{ bgm: boolean }> = ({ bgm }) => {
	useFont();
	const fmt = useFmt();
	const wide = fmt === "wide";
	return (
		<AbsoluteFill style={{ background: C.bg, color: C.fg, fontFamily: 'Inter, "Segoe UI Emoji", sans-serif' }}>
			<Bg />
			{IDS.map((k) => {
				const X = S[k];
				return (
					<Sequence key={k} name={k} from={SHOTS[k][0]} durationInFrames={SHOTS[k][1] - SHOTS[k][0]}>
						<div style={{ ...stage(fmt, k), ...(wide && k !== "hook" && k !== "cta" ? { transformOrigin: "540px 752px", transform: "translate(840px, -212px) scale(0.88)" } : {}) }}>
							<X />
						</div>
					</Sequence>
				);
			})}
			{wide ? (
				<Captions wide />
			) : (
				<div style={stage(fmt, "captions")}>
					<Captions wide={false} />
				</div>
			)}
			{IDS.map((k) => (
				<Sequence key={k} from={s(VO[k])}>
					<Audio src={staticFile(`clipify-shorts/voice/clipped/${k}.wav`)} />
				</Sequence>
			))}
			{SFX.map(([f, n, v, d], i) => (
				<Sequence key={i} from={f} durationInFrames={d}>
					<Audio src={staticFile(`clipify-shorts/sfx/${F[n]}.mp3`)} volume={v} />
				</Sequence>
			))}
			{bgm ? <Audio src={staticFile(`clipify-shorts/music/${MUSIC.file}.mp3`)} startFrom={s(MUSIC.from)} volume={(f) => MUSIC.gain * (0.24 - 0.13 * talk(f)) * interpolate(f, [0, 3, TOTAL - 40, TOTAL], [0, 1, 1, 0], { extrapolateRight: "clamp" })} /> : null}
		</AbsoluteFill>
	);
};
/** Cover: the mystery card and the question the video answers. */
export const ClippedThumb: React.FC = () => {
	useFont();
	const f = useFmt();
	const { width: W, height: Hh } = useVideoConfig();
	const wide = f === "wide",
		feed = f === "feed";
	const cw = wide ? 520 : feed ? 460 : 540,
		ch = cw * 1.3,
		cx = wide ? 1440 : W / 2,
		cy = wide ? 540 : feed ? 850 : 1130;
	return (
		<AbsoluteFill style={{ background: `radial-gradient(${W}px ${Hh * 0.8}px at ${wide ? 74 : 50}% ${wide ? 50 : 62}%, #8a1fd0 0%, #3a1263 46%, ${C.bg} 100%)`, color: "#fff", fontFamily: "Inter, sans-serif", overflow: "hidden" }}>
			{[0, 1, 2, 3, 4, 5].map((i) => {
				const sz = wide ? 170 : feed ? 160 : 190;
				const dx = (i % 2 ? 1 : -1) * (cw / 2 + sz * [0.62, 0.42, 0.62][i >> 1]),
					dy = ((i >> 1) - 1) * ch * 0.36;
				return (
					<div key={i} style={{ position: "absolute", left: cx + dx - sz / 2, top: cy + dy - sz / 2 }}>
						<Face i={i} size={sz} ring='rgba(255,255,255,.25)' />
					</div>
				);
			})}
			<div style={{ position: "absolute", left: cx - cw / 2, top: cy - ch / 2, transform: "rotate(-3deg)" }}>
				<FoilCard w={cw} h={ch} i={3} dark />
			</div>
			<div style={{ position: "absolute", left: wide ? 90 : 0, top: wide ? 300 : feed ? 60 : 300, width: wide ? 900 : W, whiteSpace: "nowrap", textAlign: wide ? "left" : "center", fontWeight: 850, letterSpacing: "-0.05em", lineHeight: 1, textShadow: "0 10px 50px rgba(0,0,0,.7)" }}>
				<div style={{ fontSize: wide ? 98 : feed ? 116 : 124 }}>Who clipped you</div>
				<div style={{ fontSize: wide ? 164 : feed ? 176 : 210, color: "#CDB8FF", transform: "rotate(-2deg)", transformOrigin: wide ? "0 50%" : undefined }}>the most?</div>
			</div>
			<div style={{ position: "absolute", left: wide ? 90 : 0, right: wide ? undefined : 0, bottom: wide ? 170 : feed ? 40 : 330, display: "flex", justifyContent: "center", alignItems: "center", gap: 20, fontSize: wide ? 88 : 80, fontWeight: 850, letterSpacing: "-0.05em", textShadow: "0 6px 30px rgba(0,0,0,.8)" }}>
				<Logo size={96} />
				Clipped 2026
			</div>
		</AbsoluteFill>
	);
};
