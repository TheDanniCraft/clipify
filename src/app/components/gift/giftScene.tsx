"use client";

import type { CSSProperties } from "react";
import Image from "next/image";
import type { GiftTheme } from "@lib/giftThemes";

/** Gives the buttons and fields inside an element the color of the theme. */
const accentStyle = (accent: string, text: string) => ({ "--accent": accent, "--accent-hover": `color-mix(in oklab, ${accent} 85%, black)`, "--accent-foreground": text, "--focus": accent }) as CSSProperties;

/** For the gift window: a hint of the theme on its background, and its buttons. */
export function windowStyle(theme: GiftTheme): CSSProperties | undefined {
	const { accent } = theme.colors;
	return accent ? { ...accentStyle(accent, "white"), backgroundColor: `color-mix(in oklab, ${accent} 7%, transparent)` } : undefined;
}

/** On a dark ground the buttons are white, so they stand out in every theme. */
export function groundButtonStyle(theme: GiftTheme): CSSProperties | undefined {
	const { accent, isGroundLight } = theme.colors;
	return isGroundLight ? (accent ? accentStyle(accent, "white") : undefined) : accentStyle("white", accent ?? "var(--color-brand-800)");
}

export const skyStyle = (theme: GiftTheme): CSSProperties => ({ backgroundImage: `linear-gradient(${theme.colors.sky.join(",")})` });
export const groundStyle = (theme: GiftTheme): CSSProperties => ({ backgroundImage: `linear-gradient(${theme.colors.ground.join(",")})` });

/** The place where the present stands. */
export default function GiftScene({ theme }: { theme: GiftTheme }) {
	return <Image unoptimized fill alt='' aria-hidden='true' src={theme.background} />;
}
