import React from "react";
import { Audio, interpolate, Sequence, staticFile } from "remotion";
import { at, s, TOTAL, VO, VoId } from "./timeline";
const F = { whoosh: "fs-877978", click: "fs-687107", riser: "fs-685256", key: "fs-766639", shutter: "fs-784946", sparkle: "fs-879797", impact: "fs-728515" };
/** Every effect is pinned to an on-screen action. */
export const SFX: [number, keyof typeof F, number, number?][] = [
	[at("hook", 6) - 2, "impact", 0.35],
	[60, "whoosh", 0.3],
	[at("clip", 2) + 1, "shutter", 0.7],
	[160, "whoosh", 0.25],
	[191, "impact", 0.16],
	[205, "impact", 0.2],
	[221, "impact", 0.24],
	[at("intro", 2) - 7, "impact", 0.45],
	[at("intro", 5), "whoosh", 0.3],
	[at("intro", 15) - 4, "sparkle", 0.35, 60],
	[548, "whoosh", 0.3],
	[at("s1", 1) + 9, "click", 0.7],
	[at("s2", 0) - 6, "whoosh", 0.25],
	[at("s2", 1), "click", 0.7],
	[at("s2", 1) + 12, "sparkle", 0.22, 50],
	[at("s3", 0) - 6, "whoosh", 0.25],
	[at("s3", 2), "key", 0.8],
	[at("s3", 2) + 27, "click", 0.7],
	[788, "whoosh", 0.35],
	[828, "whoosh", 0.14],
	[862, "whoosh", 0.14],
	[896, "whoosh", 0.14],
	[926, "whoosh", 0.3],
	[at("more", 13) - 2, "whoosh", 0.35],
	[at("more", 16) - 4, "sparkle", 0.28, 50],
	[at("cta", 5) - 2, "impact", 0.35],
	[at("cta", 7) - 7, "whoosh", 0.3],
	[at("cta", 10) - 2, "sparkle", 0.4],
];
const DUR: Record<VoId, number> = { hook: 1.56, clip: 2.78, buried: 2.2, brb: 2.59, intro: 5.46, s1: 0.88, s2: 1.84, s3: 2.34, live: 3.32, more: 4.59, cta: 4.35 };
const talk = (f: number) => Math.max(...(Object.keys(VO) as VoId[]).map((k) => interpolate(f, [s(VO[k]) - 6, s(VO[k]), s(VO[k] + DUR[k]), s(VO[k] + DUR[k]) + 10], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })));
export const Sound: React.FC<{ bgm: boolean }> = ({ bgm }) => {
	const vol = (off: number, end: number, fade: number) => (f: number) => (0.24 - 0.13 * talk(f + off)) * interpolate(f, [0, 3, end - fade, end], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
	const drop = at("intro", 2) - 6;
	return (
		<>
			{(Object.keys(VO) as VoId[]).map((k) => (
				<Sequence key={k} from={s(VO[k])}>
					<Audio src={staticFile(`clipify-shorts/voice/clips-once/${k}.wav`)} volume={1} />
				</Sequence>
			))}
			{SFX.map(([f, n, v, d], i) => (
				<Sequence key={i} from={f} durationInFrames={d}>
					<Audio src={staticFile(`clipify-shorts/sfx/${F[n]}.mp3`)} volume={v} />
				</Sequence>
			))}
			{bgm ? (
				<>
					<Sequence from={0} durationInFrames={252}>
						<Audio src={staticFile("clipify-shorts/music/house-vibez.mp3")} startFrom={s(8)} volume={vol(0, 252, 14)} />
					</Sequence>
					{/* Silence under the dead break screen, music returns with the brand. */}
					<Sequence from={drop} durationInFrames={TOTAL - drop}>
						<Audio src={staticFile("clipify-shorts/music/house-vibez.mp3")} startFrom={s(32)} volume={vol(drop, TOTAL - drop, 40)} />
					</Sequence>
				</>
			) : null}
		</>
	);
};
