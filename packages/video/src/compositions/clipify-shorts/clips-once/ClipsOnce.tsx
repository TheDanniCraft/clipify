import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { Brb, Buried, Clip, Cta, Hook, Intro, Live, More, Steps } from "./scenes";
import { Captions } from "./captions";
import { Sound } from "./audio";
import { SHOTS } from "./timeline";
import { C } from "../shared/lib";
import { useFont } from "../shared/font";
import { stage, useFmt } from "../shared/format";
const S = { hook: Hook, clip: Clip, buried: Buried, brb: Brb, intro: Intro, steps: Steps, live: Live, more: More, cta: Cta };
const Bg: React.FC = () => {
	const f = useCurrentFrame();
	return <AbsoluteFill style={{ background: `radial-gradient(1100px 1100px at ${50 + 12 * Math.sin(f / 90)}% ${28 + 6 * Math.cos(f / 70)}%, #2a1257 0%, transparent 72%), radial-gradient(1000px 700px at 50% 108%, #210e47 0%, ${C.bg} 100%)` }} />;
};
export const ClipsOnce: React.FC<{ bgm: boolean }> = ({ bgm }) => {
	useFont();
	const fmt = useFmt();
	return (
		<AbsoluteFill style={{ background: C.bg, color: C.fg, fontFamily: 'Inter, "Segoe UI Emoji", sans-serif' }}>
			<Bg />
			{/* The tall stage sits between the Shorts top bar and bottom title area. */}
			{(Object.keys(SHOTS) as (keyof typeof SHOTS)[]).map((k) => {
				const X = S[k];
				return (
					<Sequence key={k} name={k} from={SHOTS[k][0]} durationInFrames={SHOTS[k][1] - SHOTS[k][0]}>
						<div style={stage(fmt, k)}>
							<X />
						</div>
					</Sequence>
				);
			})}
			{fmt === "wide" ? (
				<Captions wide />
			) : (
				<div style={stage(fmt, "captions")}>
					<Captions />
				</div>
			)}
			<Sound bgm={bgm} />
		</AbsoluteFill>
	);
};
