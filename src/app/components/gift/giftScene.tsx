"use client";

import { type ComponentType, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import type { GiftTheme } from "@lib/giftThemes";
import GiftLayers from "./giftLayers";

type Scene = Parameters<typeof GiftLayers>[0]["scene"];
/** Loads a scene only where it is shown. */
const load = async (file: Promise<{ default: unknown }>) => {
	const scene = (await file).default as Scene;
	return function MovingScene() {
		return <GiftLayers scene={scene} />;
	};
};
const scenes: Record<string, ComponentType> = {
	classic: dynamic(() => load(import("./scenes/classic.json"))),
	christmas: dynamic(() => load(import("./scenes/christmas.json"))),
	"christmas-fireplace": dynamic(() => load(import("./scenes/christmas-fireplace.json"))),
	"new-year": dynamic(() => load(import("./scenes/new-year.json"))),
	"new-year-party": dynamic(() => load(import("./scenes/new-year-party.json"))),
	"new-year-sunrise": dynamic(() => load(import("./scenes/new-year-sunrise.json"))),
	valentine: dynamic(() => load(import("./scenes/valentine.json"))),
};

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

/** The place where the present stands. Small previews are one picture. */
export default function GiftScene({ theme, isSmall }: { theme: GiftTheme; isSmall?: boolean }) {
	const Scene = scenes[theme.id];
	return Scene && !isSmall ? <Scene /> : <Image unoptimized fill alt='' aria-hidden='true' src={theme.background} />;
}
