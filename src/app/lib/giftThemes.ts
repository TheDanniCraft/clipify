/**
 * Everything that makes a gift theme: its words, colors, shapes and pictures. It is plain data without any code,
 * so the same block can come from somewhere else than this file.
 */
export type GiftThemeData = {
	name: string;
	words: { present: string; greeting: string; title: string; text: string; example: string };
	colors: {
		/** From the top of the sky to the horizon. */
		sky: [string, string, string];
		/** Below the present, where the buttons are. */
		ground: [string, string];
		isGroundLight: boolean;
		/** Buttons and selected fields. Without it they keep Clipify's own color. */
		accent: string | null;
		paper: [string, string];
		print: string;
		ribbon: string;
		knot: string;
		inside: string;
		card: [string, string, string];
		edge: [string, string, string];
		word: string;
		label: string;
		confetti: string[];
	};
	/** SVG paths. The print sits in a box of 24, the others go from -8 to 8. Without confetti it is paper strips. */
	shapes: { print: string; twinkle: string; confetti: string | null; areLines: boolean };
	/** A picture of 1200 by 600 where the ground starts at 532, and a strip of 1200 that repeats along the top. */
	images: { scene: string; top: string | null };
	effect: "snow" | "hearts" | "dust";
};

const HEART = "M0 8C-10 1-9-7-4-7-1.5-7 0-5 0-3.5 0-5 1.5-7 4-7 9-7 10 1 0 8Z";

export const GIFT_THEMES = {
	classic: {
		name: "Classic",
		words: { present: "present", greeting: "", title: "Gift Clipify Pro", text: "Show a friend some love.", example: "Have fun with it!" },
		colors: {
			sky: ["var(--color-brand-500)", "var(--color-brand-600)", "var(--color-brand-800)"],
			ground: ["var(--color-brand-900)", "var(--color-brand-900)"],
			isGroundLight: false,
			accent: null,
			paper: ["#ffffff", "var(--color-brand-100)"],
			print: "#9a5cff26",
			ribbon: "#f5a524",
			knot: "#ffffff4d",
			inside: "var(--color-brand-900)",
			card: ["var(--color-brand-900)", "#000000", "var(--color-brand-800)"],
			edge: ["#ffffff", "var(--color-brand-400)", "var(--color-brand-200)"],
			word: "var(--color-brand-300)",
			label: "var(--color-brand-100)",
			confetti: ["#f5a524", "#ffffff", "var(--color-brand-300)", "#ff2056"],
		},
		shapes: { print: "M8 7.5v9l8 -4.5Z", twinkle: "M0-8Q0 0 8 0 0 0 0 8 0 0-8 0 0 0 0-8Z", confetti: null, areLines: false },
		images: { scene: "/gifts/classic-scene.svg", top: null },
		effect: "dust",
	},
	christmas: {
		name: "Christmas",
		words: { present: "Christmas present", greeting: "Merry Christmas!", title: "Put Pro under your buddy's tree", text: "Merry Christmas! Make someone's stream a little brighter.", example: "Enjoy the holidays!" },
		colors: {
			sky: ["#020618", "#162456", "#0069a8"],
			ground: ["#f0f9ff", "#b8e6fe"],
			isGroundLight: true,
			accent: "#007a55",
			paper: ["#fb2c36", "#c10007"],
			print: "#ffffff73",
			ribbon: "#ffffff",
			knot: "#ffb900",
			inside: "#460809",
			card: ["#9f0712", "#460809", "#000000"],
			edge: ["#fef3c6", "#fe9a00", "#fee685"],
			word: "#fee685",
			label: "#fef3c6",
			confetti: ["#fb2c36", "#ffffff", "#00d492", "#ffb900"],
		},
		shapes: { print: "M12 7v10M7.7 9.5l8.6 5M16.3 9.5l-8.6 5", twinkle: "M0-8V8M-7-4 7 4M7-4-7 4M-2.5-7 0-4.5 2.5-7M-2.5 7 0 4.5 2.5 7", confetti: null, areLines: true },
		images: { scene: "/gifts/christmas-scene.svg", top: "/gifts/christmas-top.svg" },
		effect: "snow",
	},
	valentine: {
		name: "Valentine's Day",
		words: { present: "Valentine's present", greeting: "Happy Valentine's Day!", title: "Give your +1 Clipify Pro", text: "Happy Valentine's Day! For your favorite person to stream with.", example: "You're my favorite +1" },
		colors: {
			sky: ["#a50036", "#ff2056", "#ffd6a7"],
			ground: ["#c70036", "#c70036"],
			isGroundLight: false,
			accent: "#c70036",
			paper: ["#ffffff", "#fce7f3"],
			print: "#ff637e59",
			ribbon: "#ec003f",
			knot: "#ffffff4d",
			inside: "#4d0218",
			card: ["#c70036", "#4d0218", "#861043"],
			edge: ["#ffffff", "#fb64b6", "#fccee8"],
			word: "#fccee8",
			label: "#fce7f3",
			confetti: ["#ffccd3", "#ffffff", "#fda5d5", "#ec003f"],
		},
		shapes: { print: "M12 17C6 12.5 6.7 7.8 9.6 7.8 11.1 7.8 12 9 12 9.8 12 9 12.9 7.8 14.4 7.8 17.3 7.8 18 12.5 12 17Z", twinkle: HEART, confetti: HEART, areLines: false },
		images: { scene: "/gifts/valentine-scene.svg", top: null },
		effect: "hearts",
	},
} satisfies Record<string, GiftThemeData>;

export type GiftTheme = keyof typeof GIFT_THEMES;
export const giftTheme = (theme: GiftTheme): GiftThemeData => GIFT_THEMES[theme];
