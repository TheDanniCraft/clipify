"use client";

import type { CSSProperties } from "react";
import { MotionConfig } from "motion/react";
import { giftTheme, type GiftTheme } from "@lib/giftThemes";
import SceneMotion, { Snowball } from "./sceneMotion";

/** Gives the buttons and fields inside an element the color of the theme. */
const accentStyle = (accent: string, text: string) => ({ "--accent": accent, "--accent-hover": `color-mix(in oklab, ${accent} 85%, black)`, "--accent-foreground": text, "--focus": accent }) as CSSProperties;

/** For the gift window: a hint of the theme on its background, and its buttons. */
export function windowStyle(theme: GiftTheme): CSSProperties | undefined {
	const { accent } = giftTheme(theme).colors;
	return accent ? { ...accentStyle(accent, "white"), backgroundColor: `color-mix(in oklab, ${accent} 7%, transparent)` } : undefined;
}

/** On a dark ground the buttons are white, so they stand out in every theme. */
export function groundButtonStyle(theme: GiftTheme): CSSProperties | undefined {
	const { accent, isGroundLight } = giftTheme(theme).colors;
	return isGroundLight ? (accent ? accentStyle(accent, "white") : undefined) : accentStyle("white", accent ?? "var(--color-brand-800)");
}

export const skyStyle = (theme: GiftTheme): CSSProperties => ({ backgroundImage: `linear-gradient(${giftTheme(theme).colors.sky.join(",")})` });
export const groundStyle = (theme: GiftTheme): CSSProperties => ({ backgroundImage: `linear-gradient(${giftTheme(theme).colors.ground.join(",")})` });

/** The place where the present stands. The ground stays at the bottom. As a page it leaves room for the header. */
export default function GiftScene({ theme, isPage = false }: { theme: GiftTheme; isPage?: boolean }) {
	const { images, effect } = giftTheme(theme);
	const height = isPage ? "h-160 sm:h-208" : "h-[200%]";
	return (
		<div aria-hidden='true' className='absolute inset-0 overflow-hidden'>
			<div className={`absolute inset-x-0 bottom-0 bg-cover bg-bottom bg-no-repeat ${height}`} style={{ backgroundImage: `url("${images.scene}")` }} />
			{effect === "snow" ? (
				<MotionConfig reducedMotion='user'>
					<svg viewBox='0 -300 1200 600' preserveAspectRatio='xMidYMax slice' className={`absolute inset-x-0 bottom-0 w-full motion-reduce:hidden ${height}`}>
						<Snowball />
					</svg>
				</MotionConfig>
			) : null}
			<SceneMotion effect={effect} count={isPage ? 44 : 20} />
			{images.top ? <div className={`absolute inset-x-0 h-[50px] bg-top bg-repeat-x ${isPage ? "top-[60px]" : "top-0"}`} style={{ backgroundImage: `url("${images.top}")` }} /> : null}
		</div>
	);
}
