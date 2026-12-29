import React from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { ClipCard, Logo } from "../shared/ui";
import { C } from "../shared/lib";
import { useFmt } from "../shared/format";
import { useFont } from "../shared/font";
/** Cover image: forgotten grey clips behind one clip that is back in colour. */
export const ClipsOnceThumb: React.FC = () => {
	useFont();
	const f = useFmt();
	const { width: W, height: H } = useVideoConfig();
	const wide = f === "wide";
	const big = wide ? 330 : f === "feed" ? 290 : 320;
	const small = wide ? 150 : 142;
	const w = wide ? 900 : f === "feed" ? 760 : 860;
	const cx = wide ? W - 520 : W / 2;
	const cy = wide ? 580 : f === "feed" ? 950 : 1210;
	const card = (i: number, dx: number, dy: number, r: number, s: number, gray: number, t: number) => (
		<div style={{ position: "absolute", left: cx - (w * s) / 2 + dx, top: cy - w * s * 0.375 + dy, transform: `rotate(${r}deg)`, filter: gray ? undefined : "drop-shadow(0 0 70px rgba(157,122,255,.75))" }}>
			<ClipCard i={i} w={w * s} t={t} gray={gray} meta={false} />
		</div>
	);
	return (
		<AbsoluteFill style={{ background: `radial-gradient(${W}px ${H * 0.8}px at ${wide ? 72 : 50}% ${wide ? 50 : 62}%, #5F06F5 0%, #2a1257 48%, ${C.bg} 100%)`, color: "#fff", fontFamily: "Inter, sans-serif", overflow: "hidden" }}>
			{card(3, -w * 0.3, -w * 0.2, -13, 0.78, 1, 12)}
			{card(5, w * 0.31, -w * 0.17, 12, 0.78, 1, 24)}
			{card(1, -w * 0.24, w * 0.24, 9, 0.74, 1, 12)}
			{card(4, w * 0.27, w * 0.25, -9, 0.74, 1, 14)}
			{card(0, 0, 0, -3, 1, 0, 40)}
			{wide ? <div style={{ position: "absolute", inset: 0, background: `linear-gradient(90deg, ${C.bg} 24%, rgba(16,16,16,.75) 44%, transparent 60%)` }} /> : <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: H * 0.52, background: `linear-gradient(${C.bg} 45%, transparent)` }} />}
			<div style={{ position: "absolute", left: wide ? 90 : 0, top: wide ? 205 : f === "feed" ? 70 : 230, width: wide ? 900 : W, textAlign: wide ? "left" : "center", fontWeight: 850, letterSpacing: "-0.05em", lineHeight: 0.98, textShadow: "0 10px 50px rgba(0,0,0,.7)" }}>
				<div style={{ fontSize: small }}>
					Using clips
					<br />
					only
				</div>
				<div style={{ fontSize: big, color: "#B79BFF", lineHeight: 0.95, transform: "rotate(-3deg)", transformOrigin: wide ? "0 50%" : "50% 50%" }}>once?</div>
			</div>
			<div style={{ position: "absolute", left: wide ? 90 : 0, right: wide ? undefined : 0, bottom: wide ? 90 : f === "feed" ? 44 : 260, display: "flex", justifyContent: "center", alignItems: "center", gap: 20, fontSize: 92, fontWeight: 850, letterSpacing: "-0.05em", textShadow: "0 6px 30px rgba(0,0,0,.8)" }}>
				<Logo size={104} />
				Clipify
			</div>
		</AbsoluteFill>
	);
};
