import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { at, s, SHOTS, VO, VoId } from "./timeline";
import { sp } from "../shared/lib";
// "|" = new caption page, "*" = keyword. Word order maps 1:1 to the measured word times.
const TXT: [VoId, string, number][] = [
	["clip", "A viewer | *clips your | best moment, | and chat | goes *crazy.", 2.78],
	["buried", "A week later? | *Nobody ever | sees it again.", 2.2],
	["brb", "And when you | take a *break, | your viewers | just stare | at *this.", 2.59],
	["intro", "That's where | *Clipify comes in. | It turns your | *Twitch *clips | into a | *break *screen | that plays | right on | your *stream.", 5.46],
	["s1", "Connect *Twitch.", 0.88],
	["s2", "*Clipify picks | your *top *clips | for you.", 1.84],
	["s3", "Then paste | *one *link | into your | *streaming *software.", 2.34],
	["live", "Now, you grab | a *coffee, | and your | *best *moments | keep the | show *going.", 3.32],
	["more", "You can also | put those clips | in a *gallery | on your website, | or *export them | for *social *media.", 4.59],
];
type Page = { from: number; to: number; hold: number; words: { t: string; f: number; k: boolean }[] };
export const PAGES: Page[] = TXT.flatMap(([id, txt, len]) => {
	let n = 0;
	const ps: Page[] = txt.split("|").map((pg) => {
		const ws = pg
			.trim()
			.split(/\s+/)
			.map((w) => ({ t: w.replaceAll("*", ""), k: w.startsWith("*"), f: at(id, n++) }));
		return { from: ws[0].f, to: 0, hold: 0, words: ws };
	});
	ps.forEach((p, i) => {
		p.to = i < ps.length - 1 ? ps[i + 1].from : s(VO[id] + len) + 8;
		p.hold = i < ps.length - 1 ? p.to : Math.max(p.to, id === "s1" ? s(VO.s2) - 3 : id === "s2" ? s(VO.s3) - 3 : SHOTS[id === "s3" ? "steps" : (id as "live")][1] - 3);
	});
	return ps;
});
export const Captions: React.FC<{ wide?: boolean }> = ({ wide }) => {
	const f = useCurrentFrame() + 2;
	const p = PAGES.find((x) => f >= x.from && f < (wide ? x.hold : x.to));
	if (!p) return null;
	const e = sp(f, p.from - 2, 16, 260);
	return (
		<AbsoluteFill>
			<div style={{ position: "absolute", display: "flex", alignItems: "center", transform: `scale(${0.88 + 0.12 * e})`, ...(wide ? { top: 0, bottom: 0, left: 90, width: 800, flexWrap: "wrap", alignContent: "center", columnGap: 34, rowGap: 4, transformOrigin: "0 50%" } : { top: 1320, left: 60, right: 60, height: 150, justifyContent: "center", gap: 24 }) }}>
				{p.words.map((w, i) => (
					<span key={i} style={{ fontSize: wide ? 136 : 92, lineHeight: 1.08, fontWeight: 850, letterSpacing: "-0.035em", whiteSpace: "nowrap", color: w.k && f >= w.f ? "#B79BFF" : "#fff", opacity: f >= w.f ? 1 : 0.42, WebkitTextStroke: "14px #101010", paintOrder: "stroke fill" }}>
						{w.t}
					</span>
				))}
			</div>
		</AbsoluteFill>
	);
};
