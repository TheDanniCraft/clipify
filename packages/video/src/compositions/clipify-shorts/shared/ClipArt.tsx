import React, { useId } from "react";
import { rnd } from "./lib";
export const CLIPS = [
	{ title: "Last lap overtake", by: "pixelmango", len: "0:24" },
	{ title: "1 HP boss kill", by: "noodlebyte", len: "0:30" },
	{ title: "He actually fell", by: "tiny_waffle", len: "0:12" },
	{ title: "Chat was right", by: "mossyfox", len: "0:27" },
	{ title: "The cat did WHAT", by: "lunarbagel", len: "0:18" },
	{ title: "Top corner!!", by: "zapfruit", len: "0:15" },
];
const G = ({ id, n, a, b, c }: { id: string; n: string; a: string; b: string; c?: string }) => (
	<linearGradient id={id + n} x1='0' y1='0' x2='0' y2='1'>
		<stop offset='0' stopColor={a} />
		{c ? <stop offset='.55' stopColor={c} /> : null}
		<stop offset='1' stopColor={b} />
	</linearGradient>
);
/** Original vector "gameplay", so no real game or creator footage is needed. t = frames. */
export const ClipArt: React.FC<{ i: number; t: number }> = ({ i, t }) => {
	const id = "g" + useId().replace(/[^a-zA-Z0-9]/g, "");
	const u = (n: string) => `url(#${id}${n})`;
	const k = i % 6;
	let art: React.ReactNode = null;
	if (k === 0) {
		const sway = Math.sin(t / 14) * 10;
		const rx = 160 + 46 * Math.cos(t / 22);
		art = (
			<>
				<defs>
					<G id={id} n='s' a='#1b0b4b' c='#8a2be2' b='#ff5fa2' />
					<G id={id} n='u' a='#ffe27a' b='#ff4f8b' />
					<G id={id} n='r' a='#3a1d6e' b='#150a30' />
				</defs>
				<rect width='320' height='180' fill={u("s")} />
				{[...Array(26)].map((_, j) => (
					<circle key={j} cx={rnd(j) * 320} cy={rnd(j + 50) * 60} r={0.6 + rnd(j + 9)} fill='#fff' opacity='.7' />
				))}
				<circle cx='160' cy='84' r='38' fill={u("u")} />
				{[0, 1, 2, 3].map((j) => (
					<rect key={j} x='118' y={86 + j * 8} width='84' height={1.6 + j} fill='#8a2be2' />
				))}
				<path d='M0 100 L40 72 L70 92 L108 62 L140 100Z M180 100 L214 66 L250 92 L284 70 L320 100Z' fill='#2a1158' />
				<rect y='99' width='320' height='81' fill='#1c0c40' />
				<path d='M146 99 L174 99 L330 180 L-10 180Z' fill={u("r")} />
				{[...Array(7)].map((_, j) => {
					const p = (((j + t / 5) % 7) / 7) ** 2.2;
					const y = 99 + p * 84;
					const w = 1 + p * 9;
					return <rect key={j} x={160 - w / 2} y={y} width={w} height={2 + p * 14} fill='#ffd9ff' />;
				})}
				{[-1, 1].map((d) =>
					[...Array(6)].map((_, j) => {
						const p = (((j + t / 5) % 6) / 6) ** 2.2;
						return <rect key={d + "" + j} x={160 + d * (18 + p * 165) - 2} y={99 + p * 60 - p * 26} width={1 + p * 5} height={3 + p * 40} fill={j % 2 ? "#42e8ff" : "#ff4fd8"} />;
					}),
				)}
				<g transform={`translate(${rx} 118) scale(.55)`}>
					<path d='M-24 14 L-20 -2 L-12 -12 H12 L20 -2 L24 14Z' fill='#23d5ff' />
					<rect x='-11' y='-9' width='22' height='7' rx='2' fill='#0b2b45' />
					<rect x='-22' y='3' width='9' height='4' fill='#ff3b5c' />
					<rect x='13' y='3' width='9' height='4' fill='#ff3b5c' />
				</g>
				<g transform={`translate(${160 + sway} 148) rotate(${sway * 0.4})`}>
					<ellipse cx='0' cy='20' rx='40' ry='5' fill='#000' opacity='.45' />
					<path d='M-34 18 L-30 0 L-18 -16 H18 L30 0 L34 18Z' fill='#ff3d81' />
					<path d='M-30 0 H30 L34 18 H-34Z' fill='#c91b62' />
					<path d='M-15 -12 H15 L22 -1 H-22Z' fill='#22103f' />
					<rect x='-36' y='-20' width='72' height='4' rx='2' fill='#ff8ab8' />
					<rect x='-29' y='4' width='13' height='5' rx='1' fill='#ffe27a' />
					<rect x='16' y='4' width='13' height='5' rx='1' fill='#ffe27a' />
					<rect x='-33' y='15' width='12' height='9' rx='2' fill='#0a0614' />
					<rect x='21' y='15' width='12' height='9' rx='2' fill='#0a0614' />
					<path d={`M-10 18 L-6 ${27 + 5 * Math.sin(t)} L-2 18Z M2 18 L6 ${27 + 5 * Math.cos(t)} L10 18Z`} fill='#42e8ff' />
				</g>
			</>
		);
	} else if (k === 1) {
		const hit = Math.floor(t / 9) % 2;
		const sw = Math.sin(t / 4.5) * 40;
		art = (
			<>
				<defs>
					<G id={id} n='s' a='#2b0a12' b='#ff6a2b' c='#7a1526' />
				</defs>
				<rect width='320' height='180' fill={u("s")} />
				<path d='M0 130 L30 60 L55 118 L90 40 L120 125 L200 125 L232 34 L262 112 L292 58 L320 130 V180 H0Z' fill='#3a0c18' />
				{[...Array(20)].map((_, j) => (
					<circle key={j} cx={rnd(j) * 320} cy={180 - ((t * (0.8 + rnd(j + 3)) + rnd(j + 7) * 180) % 180)} r={0.8 + rnd(j) * 1.6} fill='#ffd27a' opacity='.8' />
				))}
				<rect y='146' width='320' height='34' fill='#1c060c' />
				<g transform={`translate(${212 + hit * 3} 100)`}>
					<path d='M-46 48 C-60 -10 -34 -46 0 -46 C34 -46 60 -10 46 48Z' fill='#5b1fa8' />
					<path d='M-30 -34 L-48 -66 L-14 -44Z M30 -34 L48 -66 L14 -44Z' fill='#f1e2c4' />
					<path d='M-24 -14 L-6 -6 L-22 0Z M24 -14 L6 -6 L22 0Z' fill='#ffe14a' />
					<path d='M-24 16 H24 L18 28 L12 18 L6 28 L0 18 L-6 28 L-12 18 L-18 28Z' fill='#fff' />
				</g>
				<g transform='translate(100 126)'>
					<rect x='-9' y='-16' width='18' height='24' rx='4' fill='#38d6c4' />
					<circle cy='-24' r='10' fill='#ffd9b0' />
					<path d='M-11 -25 A11 11 0 0 1 11 -25Z' fill='#d9dde8' />
					<rect x='-8' y='7' width='6' height='14' fill='#17635b' />
					<rect x='2' y='7' width='6' height='14' fill='#17635b' />
					<g transform={`rotate(${20 + sw} 8 -8)`}>
						<rect x='8' y='-11' width='62' height='6' rx='3' fill='#e9f4ff' />
						<rect x='6' y='-15' width='5' height='14' fill='#ffc64a' />
					</g>
				</g>
				{hit ? (
					<g transform='translate(172 104)'>
						<path d='M0 -20 L5 -5 L20 0 L5 5 L0 20 L-5 5 L-20 0 L-5 -5Z' fill='#fff6c9' />
					</g>
				) : null}
				<rect x='70' y='12' width='180' height='9' rx='4.5' fill='#1c060c' />
				<rect x='72' y='14' width={Math.max(4, 40 - ((t * 0.5) % 38))} height='5' rx='2.5' fill='#ff3b5c' />
				<rect x='12' y='160' width='60' height='7' rx='3' fill='#401018' />
				<rect x='12' y='160' width='3' height='7' rx='1.5' fill='#ff3b5c' />
			</>
		);
	} else if (k === 2) {
		const c = (t % 60) / 60;
		const x = 60 + c * 130;
		const y = c < 0.45 ? 96 - Math.sin((c / 0.45) * Math.PI) * 46 : 96 + ((c - 0.45) / 0.55) ** 2 * 150;
		const sc = -(t * 0.4) % 80;
		art = (
			<>
				<defs>
					<G id={id} n='s' a='#4cc9ff' b='#c8f3ff' />
				</defs>
				<rect width='320' height='180' fill={u("s")} />
				<g fill='#fff' opacity='.9'>
					{[0, 1, 2, 3, 4].map((j) => (
						<g key={j} transform={`translate(${j * 80 + sc} ${26 + (j % 2) * 20})`}>
							<circle r='10' />
							<circle cx='12' cy='-4' r='13' />
							<circle cx='27' r='10' />
						</g>
					))}
				</g>
				<path d='M0 150 Q60 90 130 140 T270 130 T340 150 V180 H0Z' fill='#7fd6a4' />
				{[
					[0, 112],
					[220, 140],
				].map(([bx, bw]) => (
					<g key={bx}>
						<rect x={bx} y='114' width={bw} height='70' fill='#a8623a' />
						<rect x={bx} y='110' width={bw} height='12' fill='#4fc45b' />
						{[...Array(4)].map((_, j) => (
							<rect key={j} x={bx + 10 + j * 24} y={132 + (j % 2) * 16} width='14' height='7' fill='#8a4d2c' />
						))}
					</g>
				))}
				{[0, 1, 2].map((j) => (
					<ellipse key={j} cx={136 + j * 26} cy={62 - (j === 1 ? 12 : 0)} rx={7 * Math.abs(Math.cos(t / 9 + j)) + 1} ry='8' fill='#ffcf33' stroke='#e59a12' strokeWidth='2' />
				))}
				<g transform={`translate(${x} ${y}) rotate(${c > 0.45 ? (c - 0.45) * 420 : 0})`}>
					<rect x='-11' y='-12' width='22' height='24' rx='6' fill='#ff5a4e' />
					<rect x='-7' y='-5' width='16' height='9' rx='3' fill='#fff' />
					<circle cx='0' r='2' cy='-1' fill='#222' />
					<circle cx='6' r='2' cy='-1' fill='#222' />
					<rect x='-10' y='11' width='7' height='6' rx='2' fill='#7a2d9a' />
					<rect x='3' y='11' width='7' height='6' rx='2' fill='#7a2d9a' />
				</g>
			</>
		);
	} else if (k === 3 || k === 4) {
		const bob = Math.sin(t / 7) * 3;
		const talk = 3 + 4 * Math.abs(Math.sin(t / 3));
		const cat = k === 4;
		const pawn = cat ? Math.max(0, Math.sin(t / 10)) : 0;
		art = (
			<>
				<defs>
					<G id={id} n='s' a={cat ? "#0d4a52" : "#40207a"} b={cat ? "#0a2230" : "#160a30"} />
				</defs>
				<rect width='320' height='180' fill={u("s")} />
				<rect x='24' y='24' width='78' height='50' rx='5' fill='#fff' opacity='.08' />
				<rect x='224' y='20' width='70' height='86' rx='5' fill='#fff' opacity='.07' />
				{[0, 1, 2].map((j) => (
					<rect key={j} x='230' y={46 + j * 26} width='58' height='3' fill='#fff' opacity='.18' />
				))}
				<path d='M0 0 H320 V5 H0Z' fill={cat ? "#35f0c5" : "#ff5fd2"} />
				<g transform={`translate(${cat ? 120 : 160} ${bob})`}>
					<path d='M-58 180 C-56 132 -30 124 0 124 C30 124 56 132 58 180Z' fill={cat ? "#ffb13d" : "#7C4DFF"} />
					<rect x='-10' y='106' width='20' height='24' fill='#e9ac86' />
					<ellipse cy='84' rx='30' ry='35' fill='#ffcba4' />
					<path d='M-33 82 C-38 40 -14 38 2 42 C30 36 38 60 32 84 C26 66 14 62 -4 64 C-20 64 -28 70 -33 82Z' fill={cat ? "#5a2f1c" : "#24163f"} />
					<circle cx='-11' cy='85' r='3.4' fill='#22130c' />
					<circle cx='12' cy='85' r='3.4' fill='#22130c' />
					<ellipse cy='103' rx='8' ry={talk} fill='#8a2f38' />
					<path d='M-35 84 C-38 28 38 28 35 84' stroke='#f4f4f4' strokeWidth='6' fill='none' />
					<rect x='-41' y='76' width='12' height='24' rx='6' fill='#fff' />
					<rect x='29' y='76' width='12' height='24' rx='6' fill='#fff' />
				</g>
				<rect x='0' y='162' width='320' height='18' fill='#0a0616' />
				{cat ? (
					<g transform={`translate(226 ${132 - pawn * 14})`}>
						<ellipse cy='18' rx='32' ry='22' fill='#e8e4dd' />
						<circle cx='-14' cy='-8' r='20' fill='#f4f1ec' />
						<path d='M-32 -18 L-30 -38 L-16 -26Z M-10 -27 L3 -38 L4 -16Z' fill='#f4f1ec' />
						<circle cx='-21' cy='-9' r='3.5' fill='#1b8f5a' />
						<circle cx='-7' cy='-9' r='3.5' fill='#1b8f5a' />
						<path d='M-17 -1 L-11 -1 L-14 3Z' fill='#ff8fa3' />
						<path d={`M30 20 Q56 ${8 + 14 * Math.sin(t / 6)} 44 -22`} stroke='#e8e4dd' strokeWidth='8' fill='none' strokeLinecap='round' />
					</g>
				) : (
					<g transform='translate(262 128)'>
						<rect x='-4' y='-6' width='8' height='42' fill='#222' />
						<rect x='-10' y='-30' width='20' height='32' rx='10' fill='#3b3b46' />
						<path d='M-10 -18 H10 M-10 -10 H10' stroke='#777' strokeWidth='2' />
					</g>
				)}
			</>
		);
	} else {
		const c = Math.min(1, (t % 54) / 26);
		const bx = 96 + c * 142;
		const by = 150 - c * 96 - Math.sin(c * Math.PI) * 14;
		const r = 11 - c * 4.5;
		art = (
			<>
				<defs>
					<G id={id} n='s' a='#0b2a6b' b='#1f63c9' />
				</defs>
				<rect width='320' height='180' fill={u("s")} />
				{[...Array(90)].map((_, j) => (
					<circle key={j} cx={(j % 30) * 11 + 4} cy={12 + Math.floor(j / 30) * 13 + 2 * Math.sin(t / 4 + j)} r='4.4' fill={["#ffd166", "#ef476f", "#8ecae6", "#cdb4ff"][j % 4]} opacity='.55' />
				))}
				<rect y='96' width='320' height='84' fill='#2fae5a' />
				{[0, 2, 4, 6].map((j) => (
					<rect key={j} x={j * 46} y='96' width='46' height='84' fill='#38c167' />
				))}
				<g stroke='#fff' strokeWidth='.7' opacity='.45'>
					{[...Array(15)].map((_, j) => (
						<path key={j} d={`M${76 + j * 12} 40 V108`} />
					))}
					{[...Array(6)].map((_, j) => (
						<path key={j} d={`M70 ${46 + j * 12} H250`} />
					))}
				</g>
				<path d='M70 110 V38 H250 V110' stroke='#fff' strokeWidth='6' fill='none' />
				<g transform={`translate(${150 + c * 30} ${92 - c * 14}) rotate(${c * 38})`}>
					<rect x='-9' y='-14' width='18' height='24' rx='5' fill='#ffd23f' />
					<circle cy='-22' r='8' fill='#e9ac86' />
					<path d='M8 -12 L26 -30 M-8 -12 L-20 -26' stroke='#ffd23f' strokeWidth='6' strokeLinecap='round' />
					<path d='M-5 10 L-8 28 M5 10 L9 28' stroke='#222' strokeWidth='6' strokeLinecap='round' />
				</g>
				<g transform='translate(66 146)'>
					<rect x='-10' y='-22' width='20' height='28' rx='5' fill='#e63950' />
					<circle cy='-31' r='9' fill='#8d5a3a' />
					<path d='M-4 6 L-12 28 M4 6 L22 18' stroke='#fff' strokeWidth='7' strokeLinecap='round' />
				</g>
				<g transform={`translate(${bx} ${by}) rotate(${t * 20})`}>
					<circle r={r} fill='#fff' stroke='#222' strokeWidth='1.2' />
					<path d={`M0 ${-r * 0.5} L${r * 0.5} 0 L0 ${r * 0.5} L${-r * 0.5} 0Z`} fill='#222' />
				</g>
			</>
		);
	}
	return (
		<svg viewBox='0 0 320 180' preserveAspectRatio='xMidYMid slice' style={{ width: "100%", height: "100%", display: "block" }}>
			{art}
		</svg>
	);
};
