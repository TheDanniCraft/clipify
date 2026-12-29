import React from "react";
export type Mood = { brow: number; eyes: number; mouth: number; smile?: boolean; look?: number; hands?: number };
/** The invented streamer on camera, drawn on 540x960 so the same picture works split and full screen. */
export const Streamer: React.FC<{ t: number; mood: Mood }> = ({ t, mood: { brow, eyes, mouth, smile, look = 0, hands = 0 } }) => {
	const bob = Math.sin(t / 9) * 3;
	const blink = (t + 34) % 97 < 3 ? 0.12 : 1;
	return (
		<svg viewBox='0 0 540 960' width='1080' height='1920' style={{ display: "block" }}>
			<defs>
				<linearGradient id='wall' x1='0' y1='0' x2='1' y2='1'>
					<stop offset='0' stopColor='#ff5fa8' />
					<stop offset='.5' stopColor='#8b46ff' />
					<stop offset='1' stopColor='#2a7bff' />
				</linearGradient>
				<radialGradient id='lamp'>
					<stop offset='0' stopColor='#ffd27a' stopOpacity='.9' />
					<stop offset='1' stopColor='#ffd27a' stopOpacity='0' />
				</radialGradient>
			</defs>
			<rect width='540' height='960' fill='url(#wall)' />
			<circle cx='70' cy='250' r='170' fill='url(#lamp)' />
			<g fill='#3b1478' opacity='.55'>
				<rect x='0' y='300' width='132' height='10' />
				<rect x='400' y='190' width='140' height='10' />
				<rect x='400' y='330' width='140' height='10' />
			</g>
			<rect x='22' y='246' width='34' height='54' rx='6' fill='#ffd166' />
			<rect x='62' y='262' width='20' height='38' rx='4' fill='#59d9ff' />
			<path d='M92 300 h28 l-4 -26 h-20Z' fill='#fff' />
			<path d='M106 276 C84 262 88 236 98 232 C102 244 106 258 106 276 C108 252 118 238 130 240 C130 258 120 270 106 276Z' fill='#31c97b' />
			<rect x='420' y='136' width='22' height='54' rx='4' fill='#ff8fb8' />
			<rect x='446' y='148' width='18' height='42' rx='4' fill='#ffe27a' />
			<rect x='470' y='142' width='24' height='48' rx='4' fill='#7ef0d0' />
			<path d='M446 330 v-18 c-12 -4 -20 -14 -20 -30 h64 c0 16 -8 26 -20 30 v18Z' fill='#ffc94a' />
			<g transform={`translate(251 ${bob})`}>
				<path d='M-196 960 V500 L-150 420 V262 Q-150 232 -120 232 H120 Q150 232 150 262 V420 L196 500 V960Z' fill='#ffd9ea' />
				<path d='M-150 280 H-118 V430 L-160 510 V960 H-196 V500 L-150 420Z M150 280 H118 V430 L160 510 V960 H196 V500 L150 420Z' fill='#ff3d8b' />
				<path d='M-168 960 C-172 560 -166 452 -52 424 H52 C166 452 172 560 168 960Z' fill='#5F06F5' />
				<path d='M-52 424 C-40 462 40 462 52 424 L40 408 H-40Z' fill='#4300d2' />
				<path d='M-20 452 L-24 520 M20 452 L24 520' stroke='#fff' strokeWidth='6' strokeLinecap='round' />
				<path d='M-80 640 H80 L96 760 H-96Z' fill='#4d00cf' />
				<rect x='-24' y='378' width='48' height='58' rx='20' fill='#e9ac86' />
				<g transform={`rotate(${Math.sin(t / 13) * 2.4 + look * 3} 0 390)`}>
					<path d='M-78 300 C-92 214 -40 190 2 192 C56 190 92 222 78 306 C76 330 -76 330 -78 300Z' fill='#24163f' />
					<ellipse cy='318' rx='66' ry='78' fill='#ffcba4' />
					<path d='M-74 312 C-84 232 -34 216 2 222 C62 214 82 254 72 314 C62 280 44 262 6 266 C-12 282 -50 272 -74 312Z' fill='#24163f' />
					<ellipse cx='-42' cy='346' rx='13' ry='8' fill='#ff8f86' opacity='.55' />
					<ellipse cx='42' cy='346' rx='13' ry='8' fill='#ff8f86' opacity='.55' />
					{[-26, 26].map((x) => (
						<g key={x}>
							<ellipse cx={x} cy='316' rx={11 + 5 * eyes} ry={(12 + 9 * eyes) * blink} fill='#fff' />
							<circle cx={x + look * 6} cy='317' r={7 * Math.min(1, blink * 2)} fill='#22130c' />
							<path d={`M${x - 16} ${290 - brow * 12 + (x < 0 ? 3 : -2)} Q${x} ${280 - brow * 16} ${x + 16} ${290 - brow * 12 + (x < 0 ? -2 : 3)}`} stroke='#24163f' strokeWidth='7' fill='none' strokeLinecap='round' />
						</g>
					))}
					<path d='M-5 336 Q0 342 6 336' stroke='#d98f6c' strokeWidth='4' fill='none' strokeLinecap='round' />
					{mouth > 0.12 ? (
						<g>
							<ellipse cy={362 + mouth * 3} rx={smile ? 22 : 15 + mouth * 3} ry={4 + mouth * 15} fill='#7c2430' />
							<ellipse cy={362 + mouth * 13} rx='10' ry={mouth * 5} fill='#ff7f8f' />
						</g>
					) : (
						<path d={smile ? "M-20 356 Q0 376 20 356" : "M-14 363 Q0 359 14 363"} stroke='#7c2430' strokeWidth='6' fill='none' strokeLinecap='round' />
					)}
					<path d='M-76 316 C-88 172 88 172 76 316' stroke='#fff' strokeWidth='13' fill='none' />
					<rect x='-92' y='292' width='28' height='56' rx='14' fill='#fff' />
					<rect x='64' y='292' width='28' height='56' rx='14' fill='#fff' />
					<rect x='-90' y='304' width='8' height='32' rx='4' fill='#B79BFF' />
					<rect x='82' y='304' width='8' height='32' rx='4' fill='#B79BFF' />
				</g>
				{hands > 0
					? [-1, 1].map((d) => (
							<g key={d} transform={`translate(${d * 104} ${470 - hands * 150}) scale(${d} 1)`} opacity={Math.min(1, hands * 2)}>
								<path d='M-10 20 C-4 70 20 130 60 260 L108 240 C70 120 40 60 26 14Z' fill='#5F06F5' />
								<circle r='27' fill='#ffcba4' />
								<path d='M-16 -8 L-30 -34 M-4 -16 L-10 -46 M10 -14 L12 -44 M20 -4 L34 -28' stroke='#ffcba4' strokeWidth='13' strokeLinecap='round' />
							</g>
						))
					: null}
			</g>
			<g transform='translate(424 470)'>
				<path d='M10 40 L80 200 V500' stroke='#15102a' strokeWidth='12' fill='none' />
				<rect x='-24' y='-64' width='46' height='92' rx='23' fill='#2c2545' transform='rotate(-14)' />
				<path d='M-26 -34 H20 M-26 -18 H20 M-26 -2 H20' stroke='#7f74a8' strokeWidth='4' transform='rotate(-14)' />
			</g>
		</svg>
	);
};
