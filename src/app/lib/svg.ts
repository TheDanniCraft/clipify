/**
 * Turns SVG code from the CMS into the address of a picture, or null when it isn't one.
 * A browser runs no scripts in pictures and loads nothing from elsewhere.
 */
export function svgAddress(code: string, maxLength: number): string | null {
	const svg = code.trim();
	return svg.length <= maxLength && /^<svg[\s>][\s\S]*<\/svg>$/.test(svg) ? `data:image/svg+xml,${encodeURIComponent(svg)}` : null;
}
