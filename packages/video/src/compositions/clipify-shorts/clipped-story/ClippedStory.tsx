import React from "react";
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, inn, inout, rnd, s, sp, tw } from "../shared/lib";
import { useFont } from "../shared/font";
import { abs, Check, ClipCard, Logo, Tap } from "../shared/ui";
import { DAYS, Face, FoilCard, GRAD, H, LIT } from "../clipped/parts";
import { at, CUT, DUR, Id, MUSIC, TOTAL, VO, WORDS } from "./timeline";
import { Mood, Streamer } from "./Streamer";

const YELLOW = "#FFE14A";
const IDS = Object.keys(VO) as Id[];
const box: React.CSSProperties = { background: "#17112a", boxShadow: "0 24px 60px rgba(20,0,70,.45)", borderRadius: 34 };
const pop = (f: number, st: number, from = 0.7): React.CSSProperties => {
	const p = sp(f, st, 13, 210);
	return { transform: `scale(${from + (1 - from) * p})`, opacity: Math.min(1, p * 2) };
};

/** [line, index of the first measured word, caption, highlighted words] */
const CAPS: [Id, number, string, string][] = [
	["hook", 0, "somebody in my chat", "somebody"],
	["hook", 4, "clipped me 64 times", "64 times"],
	["hook", 8, "this year", ""],
	["open", 0, "so I opened", ""],
	["open", 3, "my Clipify recap", "Clipify"],
	["open", 6, "to find out who", "who"],
	["guess", 0, "I was so sure", "sure"],
	["guess", 4, "it was mossyfox", "mossyfox"],
	["nope", 0, "nope.", "nope."],
	["reveal", 0, "it's pixelmango?", "pixelmango?"],
	["lurk", 0, "who has not typed", "not"],
	["lurk", 4, "one single word", "single"],
	["lurk", 7, "all year", "all year"],
	["cta", 0, "go find out", ""],
	["cta", 3, "who clipped you", "you"],
	["cta", 6, "the most", "most"],
	["free", 0, "it's free", "free"],
];
const Captions: React.FC = () => {
	const f = useCurrentFrame();
	const i = Math.max(0, CAPS.filter(([line, word]) => f >= at(line, word) - 2).length - 1);
	const [id, n, text, key] = CAPS[i];
	if (f > s(VO[id] + DUR[id]) + 6 || (f >= CUT.hi && f < CUT.cta - 2)) return null;
	const p = i ? sp(f, at(id, n) - 2, 15, 300) : 1;
	const big = id === "nope";
	return (
		<div style={{ ...abs(65, big ? 1120 : 812, 875, 130), display: "flex", justifyContent: "center", alignItems: "center", gap: 22, transform: `scale(${0.8 + 0.2 * p}) rotate(${big ? -4 : -1}deg)` }}>
			{text.split(" ").map((w, j) => (
				<span key={j} style={{ fontSize: big ? 230 : 84, fontWeight: 900, letterSpacing: "-0.04em", whiteSpace: "nowrap", color: key.split(" ").includes(w) ? YELLOW : "#fff", WebkitTextStroke: "18px #0c0718", paintOrder: "stroke fill" }}>
					{w}
				</span>
			))}
		</div>
	);
};

/** Mouth follows the measured words, the rest of the face follows the story. */
const useMood = (f: number): Mood => {
	const talking = IDS.some((id) => WORDS[id].some(([, a, b]) => f >= s(VO[id] + a) && f < s(VO[id] + b)));
	const talk = talking ? 0.3 + 0.55 * Math.abs(Math.sin(f / 1.9)) : 0;
	if (f < CUT.open) return { brow: 0.9, eyes: 0.7, mouth: talk, look: Math.sin(f / 16) };
	if (f < CUT.guess) return { brow: 0.3, eyes: 0.3, mouth: talk, look: 0.4 };
	if (f < CUT.nope) return { brow: 0.1, eyes: 0, mouth: talk, smile: true, look: -0.3 };
	if (f < CUT.reveal) return { brow: -0.35, eyes: -0.35, mouth: talk * 0.7 };
	if (f < CUT.lurk) return { brow: 1.2, eyes: 1.1, mouth: Math.max(talk, 0.65), hands: tw(f, CUT.reveal, CUT.reveal + 8) };
	if (f < CUT.hi) return { brow: 0.6, eyes: 0.5, mouth: talk, look: Math.sin(f / 9) };
	if (f < CUT.cta) return f < CUT.hi + 14 ? { brow: 0, eyes: 0.1, mouth: 0, look: 0.6 } : { brow: 1.4, eyes: 1.3, mouth: 0.95, hands: tw(f, CUT.hi + 14, CUT.hi + 21) };
	return { brow: 0.6, eyes: 0.3, mouth: talk, smile: true };
};
const Cam: React.FC = () => {
	const f = useCurrentFrame();
	const last = Math.max(...Object.values(CUT).filter((c) => c <= f));
	const full = last === CUT.nope || last === CUT.hi;
	const punch = { [CUT.hook]: 1.08, [CUT.guess]: 1.12, [CUT.lurk]: 1.1 }[last] ?? 1.07;
	const hit = f >= CUT.hi + 14 && full ? 0.22 : 0;
	const k = (full ? 1.38 + hit : punch) + (f - last) * 0.0012;
	const shake = [CUT.reveal, CUT.hi + 14].reduce((a, c) => a + (f >= c && f < c + 10 ? (10 - (f - c)) * 1.6 : 0), 0);
	return (
		<div style={{ ...abs(0, 0, 1080, 1920), transformOrigin: "502px 640px", transform: `translate(${Math.sin(f * 2.3) * shake}px, ${Math.cos(f * 2.9) * shake + (full ? 110 : 26)}px) scale(${k})` }}>
			<Streamer t={f} mood={useMood(f)} />
		</div>
	);
};

const Scene: React.FC<{ from: number; to: number; children: React.ReactNode }> = ({ from, to, children }) => {
	const f = useCurrentFrame();
	return f >= from && f < to ? <>{children}</> : null;
};
const Panel: React.FC = () => {
	const f = useCurrentFrame();
	const n = Math.round(tw(f, 0, at("hook", 6) + 4, 1, 64));
	const tapOpen = at("open", 3);
	const count = tw(f, tapOpen + 6, at("open", 9), 0, 1, inout);
	const pick = at("guess", 6);
	const flip = tw(f, CUT.reveal - 2, CUT.reveal + 13, 180, 0, inout);
	const cell = 32;
	return (
		<div style={{ ...abs(0, 870, 1080, 1050), background: `radial-gradient(900px 620px at 46% 30%, #a33bff 0%, transparent 75%), ${GRAD}`, overflow: "hidden", boxShadow: "inset 0 10px 0 #fff" }}>
			{/* Decoration behind the post caption, so the covered area is not empty. */}
			<div style={{ ...abs(-260 - f * 1.6, 700), display: "flex", gap: 30, transform: "rotate(-4deg)" }}>
				{[0, 1, 2, 3, 4, 5].map((i, j) => (
					<ClipCard key={j} i={i} w={360} t={f + i * 15} meta={false} />
				))}
			</div>
			<Scene from={CUT.hook} to={CUT.open}>
				<div style={{ ...abs(70, 110), transform: `rotate(${-4 + Math.sin(f / 11) * 2}deg)` }}>
					<FoilCard w={370} h={490} i={Math.floor(f / 4) % 6} dark />
				</div>
				<div style={{ ...abs(470, 130, 470), ...H, fontSize: 330, color: YELLOW, fontVariantNumeric: "tabular-nums", transform: `scale(${1 + 0.14 * sp(f, at("hook", 6), 8, 260) * tw(f, at("hook", 6), at("hook", 6) + 20, 1, 0.4)})` }}>{n}</div>
				<div style={{ ...abs(470, 455, 470), ...H, fontSize: 130 }}>clips</div>
			</Scene>
			<Scene from={CUT.open} to={CUT.guess}>
				{f < tapOpen + 5 ? (
					<div style={{ ...abs(65, 130, 875, 470), ...box, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 34, ...pop(f, CUT.open - 4, 0.85) }}>
						<div style={{ display: "flex", alignItems: "center", gap: 22, fontSize: 104, fontWeight: 850, letterSpacing: "-0.05em" }}>
							<Logo size={110} />
							Clipped 2026
						</div>
						<div style={{ background: f >= tapOpen ? "#fff" : C.accent, color: f >= tapOpen ? C.accent : "#fff", borderRadius: 999, padding: "26px 64px", fontSize: 68, fontWeight: 850, letterSpacing: "-0.03em", transform: `scale(${f >= tapOpen ? 0.94 : 1})` }}>Open my recap</div>
					</div>
				) : (
					<div style={{ ...abs(65, 130, 875, 470), ...box, ...pop(f, tapOpen + 5, 0.85) }}>
						<div style={{ ...abs(0, 62, 875), ...H, fontSize: 136, fontVariantNumeric: "tabular-nums" }}>{Math.round(668 * count)} clips</div>
						<div style={{ ...abs(0, 200, 875), ...H, fontSize: 56, color: "#CDB8FF" }}>from {Math.round(155 * count)} people</div>
						<div style={{ ...abs(0, 22, 875), textAlign: "center", fontSize: 32, fontWeight: 650, color: "#a99bcf" }}>novaplays, example channel</div>
						{DAYS.map((v, i) => {
							if (v < 0 || i >= 26 * 7) return null;
							const on = v > 0 && LIT.indexOf(i) < count * 80;
							return <div key={i} style={{ ...abs(24 + Math.floor(i / 7) * cell, 270 + (i % 7) * 27, cell - 6, 21), borderRadius: 6, background: on ? `color-mix(in oklab, #b58aff ${50 + v * 50}%, #4a2b8a)` : "#2d2448" }} />;
						})}
					</div>
				)}
				<Tap f={f} at={tapOpen} x={620} y={460} />
			</Scene>
			<Scene from={CUT.guess} to={CUT.nope}>
				<div style={{ ...abs(65, 112, 875), ...H, fontSize: 68 }}>Who clips you the most?</div>
				{[
					[3, "mossyfox"],
					[1, "noodlebyte"],
					[0, "pixelmango"],
				].map(([i, name], j) => {
					const on = j === 0 && f >= pick;
					return (
						<div key={name} style={{ ...abs(65, 206 + j * 136, 875, 122), ...box, boxSizing: "border-box", padding: "0 30px", display: "flex", alignItems: "center", gap: 28, fontSize: 62, fontWeight: 850, letterSpacing: "-0.03em", ...pop(f, CUT.guess - 4 + j * 2, 0.8), ...(on ? { background: "#fff", color: C.accent } : {}) }}>
							<Face i={i as number} size={88} />
							{name}
							<div style={{ marginLeft: "auto", width: 66, height: 66, borderRadius: 99, background: on ? C.accent : "#3a2f59", display: "grid", placeItems: "center" }}>{on ? <Check size={46} p={tw(f, pick, pick + 7)} /> : null}</div>
						</div>
					);
				})}
				<Tap f={f} at={pick} x={760} y={266} />
			</Scene>
			<Scene from={CUT.reveal} to={CUT.lurk}>
				{Array.from({ length: 30 }, (_, i) => {
					const a = (i / 30) * Math.PI * 2 + rnd(i),
						d = tw(f, CUT.reveal + 6, CUT.reveal + 44, 100, 380 + 320 * rnd(i + 40));
					return <div key={i} style={{ ...abs(270 + Math.cos(a) * d, 340 + Math.sin(a) * d * 0.8 + tw(f, CUT.reveal, CUT.lurk, 0, 130, inn), 22, 32), borderRadius: 5, background: ["#fff", "#FF7EB6", YELLOW, "#59D9FF"][i % 4], transform: `rotate(${i * 40 + f * 6}deg)` }} />;
				})}
				<div style={{ ...abs(70, 110), transform: `perspective(1300px) rotateY(${flip > 90 ? flip - 180 : flip}deg) rotate(-3deg) scale(${1 + 0.05 * sp(f, CUT.reveal + 10, 9, 200)})` }}>
					<FoilCard w={370} h={490} i={flip > 90 ? 3 : 0} dark={flip > 90} name={flip > 90 ? undefined : "pixelmango"} shine={tw(f, CUT.reveal + 14, CUT.reveal + 36, 0, 1, (x) => x) || -1} />
				</div>
				<div style={{ ...abs(470, 130, 470), ...pop(f, CUT.reveal + 8) }}>
					<div style={{ ...H, fontSize: 330, color: YELLOW }}>64</div>
					<div style={{ ...H, fontSize: 150 }}>clips</div>
				</div>
			</Scene>
			<Scene from={CUT.lurk} to={CUT.hi}>
				<div style={{ ...abs(65, 130, 875, 470), ...box, ...pop(f, CUT.lurk - 4, 0.85) }}>
					<div style={{ ...abs(44, 40, 790), display: "flex", alignItems: "center", gap: 30 }}>
						<Face i={0} size={150} />
						<div>
							<div style={{ fontSize: 82, fontWeight: 850, letterSpacing: "-0.04em", lineHeight: 1.05 }}>pixelmango</div>
							<div style={{ fontSize: 46, fontWeight: 650, color: "#CDB8FF" }}>in chat this year</div>
						</div>
					</div>
					{[
						["64", "clips", "#fff", CUT.lurk],
						["0", "messages", YELLOW, at("lurk", 4) - 3],
					].map(([v, l, c, st], j) => (
						<div key={l} style={{ ...abs(44 + j * 404, 226, 384, 206), borderRadius: 26, background: "#2d2448", ...H, paddingTop: 22, boxSizing: "border-box", ...pop(f, st as number, 0.5) }}>
							<div style={{ fontSize: 120, color: c as string, lineHeight: 0.95 }}>{v}</div>
							<div style={{ fontSize: 50, letterSpacing: "-0.03em" }}>{l}</div>
						</div>
					))}
				</div>
			</Scene>
			<Scene from={CUT.cta} to={TOTAL}>
				<div style={{ ...abs(65, 106, 875), display: "flex", justifyContent: "center", alignItems: "center", gap: 20, fontSize: 92, fontWeight: 850, letterSpacing: "-0.05em", ...pop(f, CUT.cta - 4) }}>
					<Logo size={104} />
					Clipped 2026
				</div>
				<div style={{ ...abs(65, 252, 875), display: "flex", justifyContent: "center", ...pop(f, at("cta", 3) - 4) }}>
					<div style={{ background: "#fff", color: C.accent, borderRadius: 999, padding: "34px 56px", fontSize: 100, fontWeight: 850, letterSpacing: "-0.045em", lineHeight: 1, boxShadow: "0 26px 70px rgba(20,0,70,.5)", transform: `scale(${1 + 0.02 * Math.sin(f / 5)})` }}>clipify.us/recap</div>
				</div>
				<div style={{ ...abs(65, 474, 875), textAlign: "center", fontSize: 56, fontWeight: 750, ...pop(f, at("free", 0) - 3) }}>Free. Just log in with Twitch.</div>
			</Scene>
		</div>
	);
};
const Title: React.FC = () => {
	const f = useCurrentFrame();
	if ((f >= CUT.nope && f < CUT.reveal) || f >= CUT.lurk) return null;
	return (
		<div style={{ ...abs(65, 296, 875), display: "flex", justifyContent: "center" }}>
			<div style={{ background: "#fff", color: "#111", borderRadius: 20, padding: "14px 30px", fontSize: 51, fontWeight: 800, letterSpacing: "-0.035em", whiteSpace: "nowrap" }}>finding out who clips me most 👀</div>
		</div>
	);
};
const Hi: React.FC = () => {
	const f = useCurrentFrame();
	const p = sp(f, CUT.hi + 8, 12, 230);
	return (
		<Scene from={CUT.hi + 8} to={CUT.cta}>
			<div style={{ ...abs(65, 1190, 875), display: "flex", justifyContent: "center" }}>
				<div style={{ ...box, borderRadius: 40, padding: "30px 50px", display: "flex", alignItems: "center", gap: 30, fontSize: 92, fontWeight: 850, letterSpacing: "-0.04em", whiteSpace: "nowrap", transform: `scale(${0.6 + 0.4 * p})`, opacity: Math.min(1, p * 2) }}>
					<Face i={0} size={120} />
					<div>
						<div style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-0.02em", color: "#CDB8FF" }}>First message in chat</div>
						<span style={{ color: "#FFB067" }}>pixelmango:</span> hi
					</div>
				</div>
			</div>
		</Scene>
	);
};

const F = { whoosh: "fs-877978", click: "fs-687107", shutter: "fs-784946", sparkle: "fs-879797", impact: "fs-728515" };
const SFX: [number, keyof typeof F, number, number?][] = [
	...[0, 12, 24].map((f) => [f, "shutter", 0.28, 10] as [number, keyof typeof F, number, number]),
	[at("hook", 6) - 1, "impact", 0.38],
	[CUT.open - 3, "whoosh", 0.28],
	[at("open", 3), "click", 0.7],
	[CUT.guess - 3, "whoosh", 0.28],
	[at("guess", 6), "click", 0.7],
	[CUT.nope, "impact", 0.5],
	[CUT.reveal - 3, "whoosh", 0.34],
	[CUT.reveal + 11, "sparkle", 0.42, 50],
	[CUT.lurk - 3, "whoosh", 0.25],
	[at("lurk", 4) - 3, "impact", 0.3],
	[CUT.hi + 8, "click", 0.9],
	[CUT.hi + 14, "impact", 0.6],
	[CUT.cta - 3, "whoosh", 0.32],
	[at("free", 0) - 2, "sparkle", 0.35],
];
const talk = (f: number) => Math.max(...IDS.map((k) => interpolate(f, [s(VO[k]) - 6, s(VO[k]), s(VO[k] + DUR[k]), s(VO[k] + DUR[k]) + 10], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })));
/** The music drops out for "nope" and for the first chat message. */
const music = (f: number) => (0.24 - 0.13 * talk(f)) * interpolate(f, [0, 3, CUT.nope - 3, CUT.nope, CUT.reveal - 1, CUT.reveal, CUT.hi - 4, CUT.hi, CUT.cta - 1, CUT.cta, TOTAL - 20, TOTAL], [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0], { extrapolateRight: "clamp" });

/** A 9:16 story in the look of a Twitch clip: camera on top, screen below. Made for TikTok, Shorts and Reels only. */
export const ClippedStory: React.FC<{ bgm: boolean }> = ({ bgm }) => {
	useFont();
	const f = useCurrentFrame();
	const full = (f >= CUT.nope && f < CUT.reveal) || (f >= CUT.hi && f < CUT.cta);
	return (
		<AbsoluteFill style={{ background: C.bg, color: "#fff", fontFamily: 'Inter, "Segoe UI Emoji", sans-serif', overflow: "hidden" }}>
			<Cam />
			{full ? null : <Panel />}
			<Title />
			<Hi />
			<Captions />
			{IDS.map((k) => (
				<Sequence key={k} from={s(VO[k])}>
					<Audio src={staticFile(`clipify-shorts/voice/clipped-story/${k}.wav`)} />
				</Sequence>
			))}
			{SFX.map(([from, n, v, d], i) => (
				<Sequence key={i} from={Math.max(0, from)} durationInFrames={d}>
					<Audio src={staticFile(`clipify-shorts/sfx/${F[n]}.mp3`)} volume={v} />
				</Sequence>
			))}
			{bgm ? <Audio src={staticFile(`clipify-shorts/music/${MUSIC.file}.mp3`)} startFrom={s(MUSIC.from)} volume={(x) => MUSIC.gain * music(x)} /> : null}
		</AbsoluteFill>
	);
};
export const ClippedStoryThumb: React.FC = () => {
	useFont();
	return (
		<AbsoluteFill style={{ color: "#fff", fontFamily: "Inter, sans-serif", overflow: "hidden" }}>
			<div style={{ position: "absolute", transformOrigin: "502px 640px", transform: "translateY(250px) scale(1.5)" }}>
				<Streamer t={20} mood={{ brow: 1.4, eyes: 1.3, mouth: 0.95, hands: 1 }} />
			</div>
			<div style={{ ...abs(0, 290, 1080), ...H, fontSize: 124, WebkitTextStroke: "24px #0c0718", paintOrder: "stroke fill" }}>
				who clipped me
				<br />
				<span style={{ fontSize: 196, color: YELLOW }}>64 times?</span>
			</div>
			<div style={{ ...abs(0, 1370, 1080), display: "flex", justifyContent: "center", alignItems: "center", gap: 20, fontSize: 80, fontWeight: 850, letterSpacing: "-0.05em", textShadow: "0 6px 30px #000" }}>
				<Logo size={96} />
				Clipped 2026
			</div>
		</AbsoluteFill>
	);
};
