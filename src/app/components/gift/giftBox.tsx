"use client";

import { MotionConfig, motion } from "motion/react";
import Logo from "@components/logo";
import { DEFAULT_GIFT_THEME, giftLength } from "@lib/gifts";
import { giftTheme, type GiftTheme } from "@lib/giftThemes";
import GiftScene, { skyStyle } from "./giftScene";
import { scatter } from "./scatter";

/** Taps it takes to unwrap a present. Each one loosens a bit more of the wrapping. */
export const TAPS_TO_OPEN = 5;
/** Seconds after the lid lifts, until the confetti goes off and the card follows it out of the box. */
const BURST_DELAY = 0.05;
const CARD_DELAY = 0.22;
/** The confetti lies inside the box and shoots out of the opening like out of a cannon, then rains down. */
const CONFETTI = Array.from({ length: 56 }, (_, index) => {
	const side = ((index + scatter(index, 1)) / 56) * 2 - 1;
	const height = 150 + scatter(index, 2) * 180;
	const x = side * height * 0.6;
	return { from: 160 + side * 28, delay: BURST_DELAY + scatter(index, 6) * 0.35, x: [0, x, x * 1.12], y: [0, -height, -height + 130 + scatter(index, 3) * 90], rotate: 200 + scatter(index, 4) * 500, color: Math.floor(scatter(index, 5) * 4) };
});

/** x, y, size, delay in seconds */
const STARS = [
	[34, 66, 9, 0],
	[62, 28, 5, 0.9],
	[286, 52, 11, 1.6],
	[258, 20, 5, 0.4],
	[18, 142, 5, 1.9],
	[304, 132, 7, 1.1],
] as const;
/** How the bow hangs after each tap, until it falls off with the third one. */
const BOW = [
	{ x: 0, y: 0, rotate: 0, opacity: 1 },
	{ x: 0, y: 0, rotate: 9, opacity: 1 },
	{ x: 10, y: 2, rotate: -17, opacity: 1 },
	{ x: 96, y: 130, rotate: 110, opacity: 0 },
];

/** Light beams behind the card, as angles in degrees. */
const BEAMS = Array.from({ length: 12 }, (_, index) => index * 30);

type GiftBoxProps = { theme?: GiftTheme; isOpen: boolean; months?: number; taps?: number; isWaiting?: boolean; className?: string };

function lidMotion(isOpen: boolean, taps: number) {
	if (isOpen) return { x: -130, y: -90, rotate: -50, opacity: 0, transition: { duration: 0.7, ease: "easeOut" } } as const;
	if (taps >= TAPS_TO_OPEN - 1) return { x: -6, y: -13, rotate: -6, opacity: 1 };
	if (taps) return { x: 0, y: 0, rotate: 0, opacity: 1 };
	return { opacity: 1, x: 0, y: [0, -5, -2, 0], rotate: [0, -3, 2, 0], transition: { duration: 0.6, delay: 2, repeat: Infinity, repeatDelay: 4 } };
}

function boxMotion(isOpen: boolean, taps: number, isWaiting: boolean) {
	if (isOpen || !taps) return { x: 0, y: 0, rotate: 0 };
	if (isWaiting) return { x: [-3, 3, -3], y: 0, rotate: [-1.2, 1.2, -1.2], transition: { duration: 0.16, repeat: Infinity } };
	const swing = (taps % 2 ? -1.6 : 1.6) * taps;
	return { x: 0, y: [0, 0, taps * -2.5, 0, 0], rotate: [0, swing, -swing, swing / 2, 0], transition: { duration: 0.42 } };
}

/** A wrapped Clipify present. When it opens, the lid lifts and the Pro time comes out. */
export default function GiftBox({ theme = DEFAULT_GIFT_THEME, isOpen, months = 1, taps = 0, isWaiting = false, className = "" }: GiftBoxProps) {
	// An open box never gets its ribbon back, also when the page loads with it open.
	const isLoose = isOpen || taps >= TAPS_TO_OPEN - 1;
	const { colors, shapes } = giftTheme(theme);
	const paint = (color: string) => (shapes.areLines ? { stroke: color, fill: "none" } : { fill: color });
	const ribbon = { y: isLoose ? 70 : 0, opacity: isLoose ? 0 : 1 };
	return (
		<MotionConfig reducedMotion='user'>
			<svg aria-hidden='true' viewBox='0 0 320 250' className={`overflow-visible ${className}`}>
				<defs>
					<linearGradient id='gift-paper' x1='0' y1='0' x2='1' y2='1'>
						<stop offset='0' stopColor={colors.paper[0]} />
						<stop offset='1' stopColor={colors.paper[1]} />
					</linearGradient>
					<radialGradient id='gift-glow'>
						<stop offset='0' stopColor='currentColor' className='text-white' />
						<stop offset='1' stopColor='currentColor' stopOpacity='0' className='text-brand-200' />
					</radialGradient>
					<radialGradient id='gift-beam' gradientUnits='userSpaceOnUse' cx='160' cy='40' r='190'>
						<stop offset='0' stopColor='currentColor' stopOpacity='0.35' className='text-white' />
						<stop offset='1' stopColor='currentColor' stopOpacity='0' className='text-white' />
					</radialGradient>
					<pattern id='gift-print' width='26' height='26' patternUnits='userSpaceOnUse' patternTransform='rotate(-12)'>
						<path d={shapes.print} {...paint(colors.print)} />
					</pattern>
					<linearGradient id='pro-card' x1='0' y1='0' x2='1' y2='1'>
						<stop offset='0' stopColor={colors.card[0]} />
						<stop offset='0.45' stopColor={colors.card[1]} />
						<stop offset='1' stopColor={colors.card[2]} />
					</linearGradient>
					<linearGradient id='pro-edge' x1='0' y1='0' x2='1' y2='1'>
						<stop offset='0' stopColor={colors.edge[0]} />
						<stop offset='0.5' stopColor={colors.edge[1]} />
						<stop offset='1' stopColor={colors.edge[2]} />
					</linearGradient>
					<linearGradient id='pro-word' x1='0' y1='0' x2='0' y2='1'>
						<stop offset='0.2' stopColor='currentColor' className='text-white' />
						<stop offset='1' stopColor={colors.word} />
					</linearGradient>
					<linearGradient id='pro-shine'>
						<stop offset='0' stopColor='currentColor' stopOpacity='0' className='text-white' />
						<stop offset='0.5' stopColor='currentColor' stopOpacity='0.4' className='text-white' />
						<stop offset='1' stopColor='currentColor' stopOpacity='0' className='text-white' />
					</linearGradient>
					<pattern id='pro-foil' width='5' height='5' patternUnits='userSpaceOnUse' patternTransform='rotate(25)'>
						<path d='M0 0v5' className='stroke-white/10' />
					</pattern>
					<clipPath id='pro-shape'>
						<rect x='66' y='-28' width='188' height='116' rx='13' />
					</clipPath>
				</defs>
				{STARS.map(([x, y, size, delay]) => (
					<g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${size / 8})`}>
						<path className='motion-safe:animate-pulse' {...paint("white")} style={{ animationDelay: `${delay}s` }} d={shapes.twinkle} />
					</g>
				))}
				<motion.g initial={false} animate={boxMotion(isOpen, taps, isWaiting)} style={{ originX: 0.5, originY: 1 }}>
					<ellipse cx='160' cy='232' rx='92' ry='9' className='fill-black/30' />
					<motion.ellipse initial={false} animate={{ opacity: isOpen ? 0.95 : isLoose ? 0.6 : 0 }} cx='160' cy='70' rx='150' ry='110' fill='url(#gift-glow)' />
					<motion.g initial={false} animate={{ opacity: isOpen ? 1 : 0, rotate: isOpen ? 360 : 0 }} transition={{ opacity: { duration: 0.8 }, rotate: { duration: 90, ease: "linear", repeat: isOpen ? Infinity : 0 } }}>
						<circle cx='160' cy='40' r='190' className='fill-transparent' />
						{BEAMS.map((angle) => (
							<path key={angle} d='M160 40 144 -150h32Z' transform={`rotate(${angle} 160 40)`} fill='url(#gift-beam)' />
						))}
					</motion.g>
					<rect x='84' y='114' width='152' height='24' rx='4' fill={colors.inside} />
					<motion.g initial={false} animate={{ y: isOpen ? 0 : 110, scale: isOpen ? 1 : 0.5, opacity: isOpen ? 1 : 0 }} transition={{ delay: isOpen ? CARD_DELAY : 0, type: "spring", bounce: 0.35, duration: 0.8, opacity: { delay: isOpen ? CARD_DELAY : 0, duration: 0.01 } }}>
						<g transform='translate(160 38) rotate(-5) scale(0.94) translate(-160 -30)'>
							<rect x='66' y='-20' width='188' height='114' rx='13' className='fill-black/25' />
							<g clipPath='url(#pro-shape)'>
								<rect x='66' y='-28' width='188' height='116' fill='url(#pro-card)' />
								<rect x='66' y='-28' width='188' height='116' fill='url(#pro-foil)' />
								<Logo x={172} y={-4} size={68} />
								<motion.path d='M10 -40h36l-60 150h-36Z' fill='url(#pro-shine)' initial={{ x: 0 }} animate={{ x: isOpen ? 330 : 0 }} transition={{ delay: 1.1, duration: 1.6, ease: "easeInOut", repeat: isOpen ? Infinity : 0, repeatDelay: 3 }} />
							</g>
							<rect x='66.5' y='-27.5' width='187' height='115' rx='12.5' fill='none' stroke='url(#pro-edge)' />
							<Logo x={79} y={-16} size={18} />
							<text x='98' y='-3' className='fill-white text-[0.6875rem] font-semibold'>
								Clipify
							</text>
							<text x='79' y='51' fill='url(#pro-word)' className='text-5xl font-bold tracking-tight'>
								Pro
							</text>
							<text x='81' y='74' fill={colors.label} className='text-xs font-medium'>
								{giftLength(months)}
							</text>
						</g>
					</motion.g>
					{isOpen && taps
						? CONFETTI.map(({ color, delay, from, x, y, rotate }, index) => (
								<motion.g key={index} data-confetti initial={{ opacity: 0 }} animate={{ x, y, rotate: shapes.confetti ? rotate / 12 : rotate, opacity: [0, 1, 1, 0] }} transition={{ delay, duration: 2.2, times: [0, 0.36, 1], ease: [[0.15, 0.6, 0.35, 1], "easeIn"], rotate: { delay, duration: 2.2, ease: "easeOut" }, opacity: { delay, duration: 2.2, times: [0, 0.01, 0.65, 1] } }}>
									{shapes.confetti ? <path d={shapes.confetti} transform={`translate(${from} 190) scale(${0.65 + scatter(index, 7) * 0.4})`} fill={colors.confetti[color % colors.confetti.length]} /> : <rect x={from - 4} y='184' width='8' height='12' rx='2' fill={colors.confetti[color % colors.confetti.length]} />}
								</motion.g>
							))
						: null}
					<path d='M84 126h152v88a14 14 0 0 1-14 14H98a14 14 0 0 1-14-14Z' fill='url(#gift-paper)' />
					<path d='M84 126h152v88a14 14 0 0 1-14 14H98a14 14 0 0 1-14-14Z' fill='url(#gift-print)' />
					<motion.path data-testid='ribbon' initial={false} animate={ribbon} d='M146 126h28v102h-28Z' fill={colors.ribbon} />
					<path d='M84 126h152v9H84Z' className='fill-black/15' />
					<motion.g initial={false} animate={lidMotion(isOpen, taps)} style={{ originX: 0.2, originY: 1 }}>
						<rect x='74' y='94' width='172' height='36' rx='9' fill='url(#gift-paper)' />
						<rect x='74' y='94' width='172' height='36' rx='9' fill='url(#gift-print)' />
						<path d='M76 123.5h168' className='stroke-black/10' strokeWidth='1.5' />
						<motion.path initial={false} animate={ribbon} d='M146 94h28v36h-28Z' fill={colors.ribbon} />
						<motion.g initial={false} animate={BOW[isOpen ? 3 : Math.min(taps, 3)]} style={{ originX: 0.5, originY: 1 }}>
							<path d='M157 90C140 52 96 40 90 62c-5 19 32 32 67 30Z' fill={colors.ribbon} />
							<path d='M163 90c17-38 61-50 67-28 5 19-32 32-67 30Z' fill={colors.ribbon} />
							<path d='M151 84c-14-19-37-27-42-18-4 9 18 18 42 18Z' className='fill-black/25' />
							<path d='M169 84c14-19 37-27 42-18 4 9-18 18-42 18Z' className='fill-black/25' />
							<rect x='147' y='76' width='26' height='21' rx='8' fill={colors.ribbon} />
							<rect x='147' y='76' width='26' height='21' rx='8' fill={colors.knot} />
						</motion.g>
					</motion.g>
				</motion.g>
			</svg>
		</MotionConfig>
	);
}

/** The present in its scene, as the top of the gift window. */
export function GiftStage({ className = "", theme = DEFAULT_GIFT_THEME, ...box }: GiftBoxProps) {
	return (
		<div className={`relative flex items-center justify-center overflow-hidden ${className}`} style={skyStyle(theme)}>
			<GiftScene theme={theme} />
			<GiftBox {...box} theme={theme} className='relative h-full w-auto max-w-full' />
		</div>
	);
}
