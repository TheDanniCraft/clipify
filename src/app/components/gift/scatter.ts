/** A random looking number between 0 and 1 that stays the same on every render. */
export const scatter = (index: number, seed: number) => {
	const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
	// Rounded, because browsers and the server differ in the last digits of a sine.
	return Math.round((value - Math.floor(value)) * 1000) / 1000;
};
