"use client";

import { motion } from "motion/react";
import { giftTheme, type GiftThemeData } from "@lib/giftThemes";
import { scatter } from "./scatter";

/** Three depths: small, slow and faint ones are far away, big ones pass close by. */
const DEPTHS = [
	{ size: 3, seconds: 19, opacity: 0.5 },
	{ size: 5, seconds: 13, opacity: 0.75 },
	{ size: 8, seconds: 9, opacity: 0.9 },
];

/** Snow that falls, or hearts and dust that rise. People who turned motion off don't get any. */
export default function SceneMotion({ effect, count, isNear = false }: { effect: GiftThemeData["effect"]; count: number; isNear?: boolean }) {
	const falls = effect === "snow";
	return (
		<div aria-hidden='true' className='pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden'>
			{Array.from({ length: count }, (_, index) => {
				const seed = isNear ? 60 : 50;
				const depth = DEPTHS[isNear ? 2 : index % 2]!;
				const drift = Math.round(scatter(index, seed + 1) * 90 - 45);
				const path = [`translate3d(0px, -5dvh, 0)`, `translate3d(${drift}px, 50dvh, 0)`, `translate3d(${Math.round(drift / 3)}px, 105dvh, 0)`];
				const seconds = depth.seconds * (0.8 + scatter(index, seed + 2) * 0.5);
				const size = effect === "dust" ? depth.size * 0.7 : effect === "hearts" ? depth.size * 2.2 : depth.size;
				return (
					<motion.span
						key={index}
						className={`absolute top-0 ${effect === "hearts" ? "text-white" : "rounded-full bg-white"} ${isNear ? "blur-[1px]" : ""}`}
						style={{ left: `${(((index + scatter(index, seed)) / count) * 100).toFixed(2)}%`, width: size, height: size, opacity: effect === "snow" ? depth.opacity : depth.opacity * 0.55 }}
						initial={{ transform: path[falls ? 0 : 2] }}
						animate={{ transform: falls ? path : [...path].reverse() }}
						transition={{ duration: seconds, delay: -seconds * scatter(index, seed + 3), repeat: Infinity, ease: "linear" }}
					>
						{effect === "hearts" ? (
							<svg viewBox='-10 -8 20 17' className='size-full'>
								<path d={giftTheme("valentine").shapes.twinkle} fill='currentColor' />
							</svg>
						) : null}
					</motion.span>
				);
			})}
		</div>
	);
}

/** Now and then a snowball rolls through the picture and grows on the way. */
export function Snowball() {
	const trip = { duration: 11, delay: 3, repeat: Infinity, repeatDelay: 9 };
	return (
		<motion.g className='motion-reduce:hidden' initial={{ x: -700, scale: 0.6 }} animate={{ x: 700, scale: 1.25 }} transition={{ ...trip, ease: "linear" }}>
			<g transform='translate(600 250)'>
				<ellipse cx='2' cy='12' rx='13' ry='3' className='fill-sky-900/20' />
				<motion.g initial={{ rotate: 0 }} animate={{ rotate: 1800 }} transition={{ ...trip, ease: "linear" }}>
					<circle r='12' className='fill-white stroke-sky-300' strokeWidth='1' />
					<path d='M-7-4Q-2-9 4-7M-5 6Q1 9 7 4M-1-1Q2 1 5-1' className='fill-none stroke-sky-300' strokeWidth='1.5' strokeLinecap='round' />
				</motion.g>
			</g>
		</motion.g>
	);
}
