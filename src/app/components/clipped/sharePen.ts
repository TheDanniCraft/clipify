import { encode } from "uqr";

// Clipify's share images use Space Grotesk on the magenta to violet gradient. On top of that the
// picture only uses white, one grey and one highlight, so nothing competes with the artwork.
export const SHARE_FONT = { family: "Clipify Share", source: "url(/fonts/space-grotesk/space-grotesk-latin.woff2)", weight: "300 700" };
export const colors = { ink: "#ffffff", grey: "#a9a1ba", onGradient: "rgba(255,255,255,.8)", highlight: "#b69cff", panel: "#15101f", track: "rgba(255,255,255,.13)", hairline: "rgba(255,255,255,.1)" };
const { ink, panel } = colors;

export type Box = { x: number; y: number; w: number; h: number };

export function createPen(context: CanvasRenderingContext2D) {
	const setFont = (size: number, weight: number, isTight = size >= 40) => {
		context.font = `${weight} ${size}px "${SHARE_FONT.family}", system-ui, sans-serif`;
		context.letterSpacing = isTight ? `${-0.035 * size}px` : "0px";
	};
	const measure = (value: string, size: number, weight: number) => {
		setFont(size, weight);
		return context.measureText(value).width;
	};
	/** One line. It shrinks a little to fit and is shortened after that. */
	const line = (value: string, x: number, y: number, size: number, weight: number, color: string, limit = Infinity, smallest = 0.8) => {
		setFont(Math.max(size * smallest, Math.min(size, (size * limit) / measure(value, size, weight))), weight, size >= 40);
		let text = value;
		while (text.length > 2 && context.measureText(text).width > limit + 1) text = `${text.slice(0, -2).trimEnd()}…`;
		context.fillStyle = color;
		context.fillText(text, x, y);
	};
	const right = (value: string, x: number, y: number, size: number, weight: number, color: string) => line(value, x - measure(value, size, weight), y, size, weight, color);
	const fill = (box: Box, color: string | CanvasGradient, radius = 0) => {
		context.fillStyle = color;
		context.beginPath();
		context.roundRect(box.x, box.y, box.w, box.h, radius);
		context.fill();
	};
	const cover = (image: HTMLImageElement, box: Box, radius: number) => {
		context.save();
		context.beginPath();
		context.roundRect(box.x, box.y, box.w, box.h, radius);
		context.clip();
		const scale = Math.max(box.w / image.naturalWidth, box.h / image.naturalHeight);
		const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
		context.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
		context.restore();
	};
	const play = (x: number, y: number, size: number, color: string) => {
		context.fillStyle = color;
		context.fill(new Path2D(`M${x - size * 0.36} ${y - size / 2}l${size} ${size / 2}l${-size} ${size / 2}z`));
	};
	/** The same artwork as components/logo.tsx, with the wordmark next to it. */
	const logo = (x: number, y: number, size: number) => {
		context.save();
		context.translate(x, y);
		context.scale(size / 158, size / 158);
		const gradient = context.createLinearGradient(-13.6, 24.8, 77, 115.4);
		for (const [stop, color] of [
			[0, "#826aad"],
			[0.4, "#6355a0"],
			[0.8, "#4a4595"],
			[1, "#413f92"],
		] as const)
			gradient.addColorStop(stop, color);
		context.fillStyle = "#2a2a65";
		context.fill(new Path2D("M28.1,30.8l100.3,57.7c3.1,1.8,3.1,6.2,0,7.9l-100,57.7c-3.1,1.8-6.9-.4-6.9-4l-.3-115.4c0-3.5,3.8-5.8,6.9-4Z"));
		context.fillStyle = gradient;
		context.fill(new Path2D("M11.5,4.8l106.3,61.2c3.2,1.9,3.2,6.6,0,8.4L11.9,135.5c-3.2,1.9-7.3-.5-7.3-4.2l-.4-122.3c0-3.7,4-6.1,7.3-4.2Z"));
		context.fillStyle = "#fff";
		context.fill(new Path2D("M33.6,48.2l35.6,20.5c1.2.7,1.2,2.4,0,3.1l-35.5,20.5c-1.2.7-2.7-.2-2.7-1.5v-41c-.1-1.4,1.3-2.2,2.5-1.5Z"));
		context.restore();
		line("Clipify", x + size, y + size * 0.67, size * 0.66, 700, ink);
	};
	const code = (link: string, box: Box) => {
		fill(box, ink, box.w * 0.1);
		const { data, size } = encode(link, { ecc: "M", border: 0 });
		const inset = box.w * 0.09;
		const dot = (box.w - inset * 2) / size;
		context.fillStyle = panel;
		data.forEach((cells, down) =>
			cells.forEach((on, across) => {
				if (on) context.fillRect(box.x + inset + across * dot, box.y + inset + down * dot, dot + 0.4, dot + 0.4);
			}),
		);
	};
	return { measure, line, right, fill, cover, play, logo, code };
}

export type Pen = ReturnType<typeof createPen>;
