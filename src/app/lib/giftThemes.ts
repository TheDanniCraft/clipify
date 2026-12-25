/** How a present looks and what it says. Campaigns only name the themes people can choose. */
export type GiftTheme = {
	/** Gifts remember their theme by this, so never change or reuse one. */
	id: string;
	name: string;
	words: { present: string; greeting: string; title: string; text: string; example: string };
	colors: {
		/** From the top of the sky to the horizon. */
		sky: string[];
		/** Below the present, where the buttons are. */
		ground: string[];
		isGroundLight: boolean;
		/** Buttons and selected fields. Without it they keep Clipify's own color. */
		accent: string | null;
		paper: string[];
		print: string;
		ribbon: string;
		knot: string;
		inside: string;
		card: string[];
		edge: string[];
		word: string;
		label: string;
		confetti: string[];
	};
	/** SVG paths. The print sits in a box of 24, the others go from -8 to 8. Without confetti it is paper strips. */
	shapes: { print: string; twinkle: string; confetti: string | null; areLines: boolean };
	/**
	 * The address of one drawing behind the present, see docs/campaigns.md. It is stretched over the whole space, so it has no
	 * viewBox of its own, keeps the ground at the bottom and brings its own movement.
	 */
	background: string;
};

export const CLASSIC_THEME: GiftTheme = {
	id: "classic",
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
	background: "/gifts/classic.svg",
};

const CHRISTMAS_WORDS = { present: "Christmas present", greeting: "Merry Christmas!", title: "Put Pro under your buddy's tree", text: "Merry Christmas! Make someone's stream a little brighter.", example: "Enjoy the holidays!" };
const SNOWFLAKES = { print: "M12 7v10M7.7 9.5l8.6 5M16.3 9.5l-8.6 5", twinkle: "M0-8V8M-7-4 7 4M7-4-7 4M-2.5-7 0-4.5 2.5-7M-2.5 7 0 4.5 2.5 7", confetti: null, areLines: true };

/** Every theme there is. To add one, see docs/campaigns.md. */
export const GIFT_THEMES: GiftTheme[] = [
	CLASSIC_THEME,
	{
		id: "christmas",
		name: "Snowy village",
		words: CHRISTMAS_WORDS,
		colors: { sky: ["#020618", "#162456", "#0069a8"], ground: ["#f0f9ff", "#b8e6fe"], isGroundLight: true, accent: "#007a55", paper: ["#fb2c36", "#c10007"], print: "#ffffff73", ribbon: "#ffffff", knot: "#ffb900", inside: "#460809", card: ["#9f0712", "#460809", "#000000"], edge: ["#fef3c6", "#fe9a00", "#fee685"], word: "#fee685", label: "#fef3c6", confetti: ["#fb2c36", "#ffffff", "#00d492", "#ffb900"] },
		shapes: SNOWFLAKES,
		background: "/gifts/christmas.svg",
	},
	{
		id: "christmas-fireplace",
		name: "Fireplace",
		words: CHRISTMAS_WORDS,
		colors: { sky: ["#1c0a07", "#3b120b", "#6b2413"], ground: ["#5b2a10", "#2b1207"], isGroundLight: false, accent: "#c10007", paper: ["#fff7ed", "#fed7aa"], print: "#c1000738", ribbon: "#c10007", knot: "#ffb900", inside: "#461901", card: ["#016630", "#032e15", "#000000"], edge: ["#fef3c6", "#fe9a00", "#fee685"], word: "#fee685", label: "#fef3c6", confetti: ["#fb2c36", "#fff7ed", "#00a63e", "#ffb900"] },
		// Indoors, so sparks and stars instead of snow.
		shapes: { print: "M12 6Q12 12 18 12 12 12 12 18 12 12 6 12 12 12 12 6Z", twinkle: CLASSIC_THEME.shapes.twinkle, confetti: null, areLines: false },
		background: "/gifts/christmas-fireplace.svg",
	},
	{
		id: "valentine",
		name: "Valentine's Day",
		words: { present: "Valentine's present", greeting: "Happy Valentine's Day!", title: "Give your +1 Clipify Pro", text: "Happy Valentine's Day! For your favorite person to stream with.", example: "You're my favorite +1" },
		colors: { sky: ["#a50036", "#ff2056", "#ffd6a7"], ground: ["#c70036", "#c70036"], isGroundLight: false, accent: "#c70036", paper: ["#ffffff", "#fce7f3"], print: "#ff637e59", ribbon: "#ec003f", knot: "#ffffff4d", inside: "#4d0218", card: ["#c70036", "#4d0218", "#861043"], edge: ["#ffffff", "#fb64b6", "#fccee8"], word: "#fccee8", label: "#fce7f3", confetti: ["#ffccd3", "#ffffff", "#fda5d5", "#ec003f"] },
		shapes: { print: "M12 17C6 12.5 6.7 7.8 9.6 7.8 11.1 7.8 12 9 12 9.8 12 9 12.9 7.8 14.4 7.8 17.3 7.8 18 12.5 12 17Z", twinkle: "M0 8C-10 1-9-7-4-7-1.5-7 0-5 0-3.5 0-5 1.5-7 4-7 9-7 10 1 0 8Z", confetti: "M0 8C-10 1-9-7-4-7-1.5-7 0-5 0-3.5 0-5 1.5-7 4-7 9-7 10 1 0 8Z", areLines: false },
		background: "/gifts/valentine.svg",
	},
];

export const isGiftTheme = (id: unknown): id is string => GIFT_THEMES.some((theme) => theme.id === id);
export const themeById = (id: string | null | undefined) => GIFT_THEMES.find((theme) => theme.id === id) ?? CLASSIC_THEME;
