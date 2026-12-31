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

const NEW_YEAR_WORDS = { present: "New Year's present", greeting: "Happy New Year!", title: "Start your friend's year with Pro", text: "Happy New Year! Here's to a year full of good clips.", example: "To a great year!" };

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
		id: "new-year",
		name: "Fireworks",
		words: NEW_YEAR_WORDS,
		colors: { sky: ["#050421", "#17105a", "#6b2a86"], ground: ["#120d3d", "#080520"], isGroundLight: false, accent: "#4a34c2", paper: ["#ffe9a8", "#f5b01e"], print: "#241a6359", ribbon: "#2f2196", knot: "#ffd230", inside: "#120d3d", card: ["#2f2196", "#120d3d", "#000000"], edge: ["#fff7e0", "#f5b01e", "#ffe9a8"], word: "#ffd230", label: "#fff1c4", confetti: ["#ffd230", "#ffffff", "#ff637e", "#53eafd"] },
		shapes: { print: "M12 6v3.5M12 14.5V18M6 12h3.5M14.5 12H18M7.8 7.8l2.4 2.4M13.8 13.8l2.4 2.4M16.2 7.8l-2.4 2.4M10.2 13.8l-2.4 2.4", twinkle: "M0-8V-3M0 3V8M-8 0H-3M3 0H8M-5.5-5.5-2.5-2.5M2.5 2.5 5.5 5.5M5.5-5.5 2.5-2.5M-2.5 2.5-5.5 5.5", confetti: null, areLines: true },
		background: "/gifts/new-year.svg",
	},
	{
		id: "new-year-party",
		name: "Party",
		words: NEW_YEAR_WORDS,
		colors: { sky: ["#021a18", "#06403a", "#0d6b5e"], ground: ["#04211e", "#020f0e"], isGroundLight: false, accent: "#0a6b5e", paper: ["#ff8fc4", "#e0408f"], print: "#ffffff8c", ribbon: "#ffd230", knot: "#fff7e0", inside: "#4a0a2c", card: ["#0b5c51", "#04211e", "#000000"], edge: ["#fff7e0", "#f5b01e", "#ffe9a8"], word: "#ffd230", label: "#d8fff5", confetti: ["#ffd230", "#ffffff", "#ff7ab8", "#5eead4"] },
		shapes: { print: "M6.7 8A1.3 1.3 0 1 0 9.3 8A1.3 1.3 0 1 0 6.7 8ZM14.2 8A1.3 1.3 0 1 0 16.8 8A1.3 1.3 0 1 0 14.2 8ZM10.7 12A1.3 1.3 0 1 0 13.3 12A1.3 1.3 0 1 0 10.7 12ZM6.7 16A1.3 1.3 0 1 0 9.3 16A1.3 1.3 0 1 0 6.7 16ZM14.2 16A1.3 1.3 0 1 0 16.8 16A1.3 1.3 0 1 0 14.2 16Z", twinkle: CLASSIC_THEME.shapes.twinkle, confetti: null, areLines: false },
		background: "/gifts/new-year-party.svg",
	},
	{
		id: "new-year-sunrise",
		name: "First sunrise",
		words: NEW_YEAR_WORDS,
		colors: { sky: ["#241d5c", "#7a2f74", "#f58a66"], ground: ["#fff4ea", "#ffdfcc"], isGroundLight: true, accent: "#a82e5c", paper: ["#2f7fc4", "#1c3f86"], print: "#ffffff59", ribbon: "#fff7ed", knot: "#ffb900", inside: "#10234f", card: ["#93407e", "#2b2467", "#120d33"], edge: ["#fff7ed", "#ff9e6b", "#ffd9c2"], word: "#ffd9a8", label: "#ffe9dc", confetti: ["#ffb900", "#ffffff", "#e8395f", "#9a5cff"] },
		shapes: { print: "M8 14.5A4 4 0 0 1 16 14.5ZM11.5 9V6.5H12.5V9ZM7.7 10.7 6 9 6.7 8.3 8.4 10ZM16.3 10.7 18 9 17.3 8.3 15.6 10Z", twinkle: CLASSIC_THEME.shapes.twinkle, confetti: null, areLines: false },
		background: "/gifts/new-year-sunrise.svg",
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
