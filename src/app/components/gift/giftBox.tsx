"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MotionConfig, animate, motion, useMotionValue, useReducedMotion, useTransform, type ValueAnimationTransition, type MotionValue, type PanInfo } from "motion/react";
import Logo from "@components/logo";
import { giftLength } from "@lib/gifts";
import { CLASSIC_THEME, type GiftTheme } from "@lib/giftThemes";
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

/** How far a present is packed. While it is "write", the sender still decides on the message. From "card" to "ribbon" they add that piece by hand. */
const PACK_STEPS = ["write", "card", "lid", "ribbon", "done"] as const;
export type PackStep = (typeof PACK_STEPS)[number];
const isBefore = (step: PackStep, other: PackStep) => PACK_STEPS.indexOf(step) < PACK_STEPS.indexOf(other);

type GiftBoxProps = { theme?: GiftTheme; isOpen: boolean; step?: PackStep; /** Lets the sender pack by hand. Called when the piece of this step is in its place. */ onPlace?: () => void; isTappable?: boolean; months?: number; taps?: number; isWaiting?: boolean; className?: string };

type BoxState = { isOpen: boolean; step: PackStep; isTappable: boolean; isWaiting: boolean; taps: number; /** The sender moves a piece right now. */ isHeld: boolean };

/** What the sender does in each step, and the step after it. */
export const PACKING: Partial<Record<PackStep, { title: string; text: string; next: PackStep }>> = {
	card: { title: "Put the card in", text: "Drag it into the box.", next: "lid" },
	lid: { title: "Close the box", text: "Drag the lid onto it.", next: "ribbon" },
	ribbon: { title: "Tie the ribbon", text: "Pull it all the way down. After that, nothing can be changed.", next: "done" },
	done: { title: "Your gift is packed", text: "Your link is almost there.", next: "done" },
};
/** How long the finished present is shown before the link, in milliseconds. */
export const PACKED_TIME = 1500;
/** The way the ribbon is pulled, from the top of the lid to the bottom of the box. */
const RIBBON_LENGTH = 134;
/** The part of the ribbon that lies on the lid. The rest is on the box. */
const LID_RIBBON = 34;
/** Where the lid waits, seen from its place on the box. */
const LID_START = { x: 0, y: -92, rotate: -7 };
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/** The shine moves far beyond the card, so its center has to be given. */
const CARD_CENTER = { transformBox: "view-box", originX: "160px", originY: "38px" } as const;

/** How far the card goes down until it is completely in the box. */
const CARD_DEPTH = 134;
/** Seconds the card needs for that by itself. */
const SINKING = 0.4;

/** The closer the card gets to the opening, the smaller it is and the more the box pulls it to its middle, so it always fits in. */
function cardAt({ x, y }: { x: number; y: number }) {
	const closeness = clamp(y / 60) * clamp((190 - Math.abs(x)) / 60);
	return { place: { x: x * (1 - closeness) ** 2, y: y - Math.max(0, y - CARD_DEPTH) * closeness, scale: 1 - closeness * 0.42 }, isClose: closeness > 0.65 && y > CARD_DEPTH - 14 };
}

/** The lid leans to the side it is moved to. Near the box it straightens up and snaps onto it. */
function lidAt(offset: { x: number; y: number }) {
	const [x, y] = [offset.x, offset.y + LID_START.y];
	const closeness = clamp((75 - Math.hypot(x, y)) / 45);
	return { place: { x: x * (1 - closeness), y: y * (1 - closeness), rotate: (LID_START.rotate + clamp(x / 8, -12, 12)) * (1 - closeness) }, isClose: closeness > 0.6 };
}

/** A piece that waits for the sender moves a little towards its place. */
const nudge = { duration: 1.8, repeat: Infinity, repeatDelay: 0.6, ease: "easeInOut" } as const;

function lidMotion({ isOpen, step, taps, isHeld }: BoxState) {
	if (isOpen) return { x: -130, y: -90, rotate: -50, opacity: 0, transition: { duration: 0.7, ease: "easeOut" } } as const;
	if (isBefore(step, "lid")) return { x: 0, y: 0, rotate: 0, opacity: 0, transition: { duration: 0.2 } };
	if (step === "lid") return { x: 0, y: isHeld ? 0 : [0, 12, 0, 0, 0, 0, 0], rotate: isHeld ? 0 : [0, 0, 0, -5, 5, -3, 0], opacity: 1, transition: { ...(isHeld ? { duration: 0.15 } : nudge), opacity: { delay: 0.35, duration: 0.3 } } };
	if (taps >= TAPS_TO_OPEN - 1) return { x: -6, y: -13, rotate: -6, opacity: 1 };
	if (taps) return { x: 0, y: 0, rotate: 0, opacity: 1 };
	return { x: 0, y: 0, rotate: 0, opacity: 1, transition: { type: "spring", bounce: 0.3, duration: 0.6 } } as const;
}

/** While the sender packs, the length of the ribbon follows their finger. This only moves it away again. */
const ribbonMotion = ({ isOpen, taps }: BoxState) => (isOpen || taps >= TAPS_TO_OPEN - 1 ? { y: 70, opacity: 0 } : { y: 0, opacity: 1 });

function bowMotion({ isOpen, step, taps }: BoxState) {
	if (isBefore(step, "done")) return { ...BOW[0]!, scale: 0, transition: { duration: 0.2 } };
	if (isOpen || taps) return { ...BOW[isOpen ? 3 : Math.min(taps, 3)]!, scale: 1 };
	return { ...BOW[0]!, scale: 1, transition: { delay: 0.25, type: "spring", bounce: 0.5, duration: 0.6 } } as const;
}

function boxMotion({ isOpen, isTappable, isWaiting, taps }: BoxState) {
	// The whole present wiggles now and then, so people see that they can tap it.
	if (isTappable && !isOpen && !taps) return { x: 0, y: 0, rotate: [0, -2.5, 2.5, -1.5, 0], transition: { duration: 0.6, delay: 2, repeat: Infinity, repeatDelay: 4 } };
	if (isOpen || !taps) return { x: 0, y: 0, rotate: 0 };
	if (isWaiting) return { x: [-3, 3, -3], y: 0, rotate: [-1.2, 1.2, -1.2], transition: { duration: 0.16, repeat: Infinity } };
	const swing = (taps % 2 ? -1.6 : 1.6) * taps;
	return { x: 0, y: [0, 0, taps * -2.5, 0, 0], rotate: [0, swing, -swing, swing / 2, 0], transition: { duration: 0.42 } };
}

/** A wrapped Clipify present. When it opens, the lid lifts and the Pro time comes out. */
export default function GiftBox({ theme = CLASSIC_THEME, isOpen, step = "done", onPlace, isTappable = false, months = 1, taps = 0, isWaiting = false, className = "" }: GiftBoxProps) {
	const svg = useRef<SVGSVGElement>(null);
	const isStill = useReducedMotion();
	const [isHeld, setIsHeld] = useState(false);
	const [isLidOn, setIsLidOn] = useState(false);
	const waitsForLid = isBefore(step, "ribbon");
	const card = { x: useMotionValue(0), y: useMotionValue(0), scale: useMotionValue(1) };
	const lid = { x: useMotionValue(0), y: useMotionValue(waitsForLid ? LID_START.y : 0), rotate: useMotionValue(waitsForLid ? LID_START.rotate : 0) };
	const pulled = useMotionValue(step === "done" ? RIBBON_LENGTH : 0);
	const pulledFrom = useMotionValue(0);
	const lidRibbon = useTransform(pulled, [0, LID_RIBBON], [0, 1]);
	const boxRibbon = useTransform(pulled, [LID_RIBBON, RIBBON_LENGTH], [0, 1]);
	const state = { isOpen, step, isTappable, isWaiting, taps, isHeld };
	const isCardOut = isOpen || isBefore(step, "lid");

	const move = (value: MotionValue<number>, to: number, options: ValueAnimationTransition<number>) => void (isStill ? value.set(to) : animate(value, to, options));
	const moveCard = (to: { x: number; y: number; scale: number }, options: ValueAnimationTransition<number>) => (["x", "y", "scale"] as const).forEach((key) => move(card[key], to[key], options));
	const moveLid = (to: { x: number; y: number; rotate: number }, options: ValueAnimationTransition<number>) => (["x", "y", "rotate"] as const).forEach((key) => move(lid[key], to[key], options));
	const back = { type: "spring", bounce: 0.25, duration: 0.5 } as const;

	useEffect(() => {
		const timers: ReturnType<typeof setTimeout>[] = [];
		// The card sinks into the box, and the lid and the ribbon finish the way they were moved.
		if (step === "lid" || (!isBefore(step, "lid") && card.y.get())) {
			moveCard({ x: 0, y: CARD_DEPTH, scale: 0.5 }, { duration: SINKING, ease: "easeIn" });
			// Once it is hidden, it waits in the middle for the moment the present opens.
			timers.push(setTimeout(() => moveCard({ x: 0, y: 0, scale: 1 }, { duration: 0 }), SINKING * 1000 + 100));
		}
		if (isBefore(step, "ribbon")) moveLid(LID_START, { duration: 0 });
		else {
			// A lid that is already close needs less time. The ribbon follows as soon as it lies still.
			const duration = 0.2 + Math.min(1, Math.abs(lid.y.get() / LID_START.y)) * 0.3;
			moveLid({ x: 0, y: 0, rotate: 0 }, { duration, ease: "easeOut" });
			timers.push(setTimeout(() => setIsLidOn(true), duration * 1000));
		}
		move(pulled, step === "done" ? RIBBON_LENGTH : 0, { duration: step === "done" ? 0.3 : 0 });
		return () => {
			timers.forEach(clearTimeout);
			setIsLidOn(false);
		};
		// Only a new step moves the pieces.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [step]);

	/** People drag a piece to its place. Letting go somewhere else sends it back. */
	const drag = (name: PackStep, follow: (offset: PanInfo["offset"]) => void, drop: (offset: PanInfo["offset"]) => void, start?: () => void) =>
		onPlace && step === name
			? {
					onPanStart: () => {
						start?.();
						setIsHeld(true);
					},
					onPan: (_: unknown, { offset }: PanInfo) => follow(offset),
					onPanEnd: (_: unknown, { offset }: PanInfo) => {
						setIsHeld(false);
						drop(offset);
					},
					className: "cursor-grab touch-none active:cursor-grabbing",
				}
			: {};
	const dragCard = drag(
		"card",
		(offset) => moveCard(cardAt(offset).place, { duration: 0 }),
		(offset) => (cardAt(offset).isClose ? onPlace?.() : moveCard({ x: 0, y: 0, scale: 1 }, back)),
	);
	const dragLid = drag(
		"lid",
		(offset) => moveLid(lidAt(offset).place, { duration: 0 }),
		(offset) => (lidAt(offset).isClose ? onPlace?.() : moveLid(LID_START, back)),
	);
	// The ribbon stays where people let go of it, so they can also pull it up again.
	const dragRibbon = drag(
		"ribbon",
		({ y }) => pulled.set(clamp(pulledFrom.get() + y, 0, RIBBON_LENGTH)),
		() => {
			if (pulled.get() > RIBBON_LENGTH * 0.93) onPlace?.();
		},
		() => {
			pulledFrom.set(pulled.get());
		},
	);
	// An open box never gets its ribbon back, also when the page loads with it open.
	const isLoose = isOpen || taps >= TAPS_TO_OPEN - 1;
	const { colors, shapes } = theme;
	const paint = (color: string) => (shapes.areLines ? { stroke: color, fill: "none" } : { fill: color });
	return (
		<MotionConfig
			reducedMotion='user'
			transformPagePoint={(point) => {
				// Fingers move in pixels, the drawing is scaled.
				const scale = (svg.current?.getBoundingClientRect().width || 320) / 320;
				return { x: point.x / scale, y: point.y / scale };
			}}
		>
			<svg ref={svg} aria-hidden='true' viewBox='0 0 320 250' className={`select-none overflow-visible ${onPlace ? "touch-none" : ""} ${className}`}>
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
				<motion.g initial={false} animate={boxMotion(state)} style={{ originX: 0.5, originY: 1 }}>
					<ellipse cx='160' cy='232' rx='92' ry='9' className='fill-black/30' />
					<motion.ellipse initial={false} animate={{ opacity: isOpen ? 0.95 : isLoose ? 0.6 : 0 }} cx='160' cy='70' rx='150' ry='110' fill='url(#gift-glow)' />
					<motion.g initial={false} animate={{ opacity: isOpen ? 1 : 0, rotate: isOpen ? 360 : 0 }} transition={{ opacity: { duration: 0.8 }, rotate: { duration: 90, ease: "linear", repeat: isOpen ? Infinity : 0 } }}>
						<circle cx='160' cy='40' r='190' className='fill-transparent' />
						{BEAMS.map((angle) => (
							<path key={angle} d='M160 40 144 -150h32Z' transform={`rotate(${angle} 160 40)`} fill='url(#gift-beam)' />
						))}
					</motion.g>
					<rect x='84' y='114' width='152' height='24' rx='4' fill={colors.inside} />
					<motion.g data-testid='card' style={{ ...card, ...CARD_CENTER }} {...dragCard}>
						<motion.g
							style={CARD_CENTER}
							initial={false}
							animate={{ y: step === "card" && !isHeld ? [0, 14, 0] : isCardOut ? 0 : CARD_DEPTH, scale: isCardOut ? 1 : 0.5, opacity: isCardOut ? 1 : 0 }}
							transition={step === "card" && !isHeld ? { ...nudge, scale: { duration: 0.2 }, opacity: { duration: 0 } } : isCardOut ? { delay: CARD_DELAY, type: "spring", bounce: 0.35, duration: 0.8, opacity: { delay: CARD_DELAY, duration: 0.01 } } : { delay: SINKING + 0.1, duration: 0.01, opacity: { delay: SINKING, duration: 0.01 } }}
						>
							<g transform='translate(160 38) rotate(-5) scale(0.94) translate(-160 -30)'>
								<rect x='66' y='-20' width='188' height='114' rx='13' className='fill-black/25' />
								<g clipPath='url(#pro-shape)'>
									<rect x='66' y='-28' width='188' height='116' fill='url(#pro-card)' />
									<rect x='66' y='-28' width='188' height='116' fill='url(#pro-foil)' />
									<Logo x={172} y={-4} size={68} />
									<motion.path d='M10 -40h36l-60 150h-36Z' fill='url(#pro-shine)' initial={{ x: 0 }} animate={{ x: isCardOut ? 330 : 0 }} transition={{ delay: 1.1, duration: 1.6, ease: "easeInOut", repeat: isCardOut ? Infinity : 0, repeatDelay: 3 }} />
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
					<motion.path data-testid='ribbon' initial={false} animate={ribbonMotion(state)} style={{ originY: 0, scaleY: boxRibbon }} d='M146 126h28v102h-28Z' fill={colors.ribbon} />
					<path d='M84 126h152v9H84Z' className='fill-black/15' />
					<motion.g style={lid} {...dragLid}>
						<motion.g initial={false} data-testid='lid' animate={lidMotion(state)} style={{ originX: 0.2, originY: 1 }}>
							<rect x='74' y='94' width='172' height='36' rx='9' fill='url(#gift-paper)' />
							<rect x='74' y='94' width='172' height='36' rx='9' fill='url(#gift-print)' />
							<path d='M76 123.5h168' className='stroke-black/10' strokeWidth='1.5' />
							<motion.path initial={false} animate={ribbonMotion(state)} style={{ originY: 0, scaleY: lidRibbon }} d='M146 94h28v36h-28Z' fill={colors.ribbon} />
							<motion.g initial={false} animate={bowMotion(state)} style={{ originX: 0.5, originY: 1 }}>
								<path d='M157 90C140 52 96 40 90 62c-5 19 32 32 67 30Z' fill={colors.ribbon} />
								<path d='M163 90c17-38 61-50 67-28 5 19-32 32-67 30Z' fill={colors.ribbon} />
								<path d='M151 84c-14-19-37-27-42-18-4 9 18 18 42 18Z' className='fill-black/25' />
								<path d='M169 84c14-19 37-27 42-18 4 9-18 18-42 18Z' className='fill-black/25' />
								<rect x='147' y='76' width='26' height='21' rx='8' fill={colors.ribbon} />
								<rect x='147' y='76' width='26' height='21' rx='8' fill={colors.knot} />
							</motion.g>
						</motion.g>
					</motion.g>
					{step === "ribbon" && isLidOn ? (
						<motion.g data-testid='pull' style={{ y: pulled }} {...dragRibbon}>
							<motion.g initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", bounce: 0.4, duration: 0.35 }}>
								<circle cx='160' cy='92' r='34' className='fill-transparent' />
								<circle cx='160' cy='92' r='26' className='fill-white/30 motion-safe:animate-pulse' />
								<rect x='140' y='80' width='40' height='24' rx='12' fill={colors.ribbon} className='stroke-black/20' />
								<path d='M152 89l8 7 8-7' fill='none' strokeWidth='3' strokeLinecap='round' strokeLinejoin='round' className='stroke-black/40' />
							</motion.g>
						</motion.g>
					) : null}
				</motion.g>
			</svg>
		</MotionConfig>
	);
}

/** The present in its scene, as the top of the gift window. On wide screens it is the left half. While the sender packs it, the scene fills the whole window. */
export function GiftStage({ theme = CLASSIC_THEME, children, ...box }: GiftBoxProps & { children?: ReactNode }) {
	const isLarge = Boolean(children);
	return (
		<div className={`absolute left-0 top-0 w-full flex flex-col items-center justify-end overflow-hidden transition-[height,width] duration-500 motion-reduce:transition-none ${isLarge ? "h-full" : "h-60 sm:h-full sm:w-1/2"}`} style={skyStyle(theme)}>
			<GiftScene theme={theme} />
			{children}
			<GiftBox {...box} theme={theme} className={`relative w-auto max-w-full shrink-0 transition-[height,margin] duration-500 motion-reduce:transition-none ${isLarge ? "mb-20 h-60 sm:mb-14 sm:h-72" : "mb-4 h-44 sm:mb-14 sm:h-68"}`} />
		</div>
	);
}
