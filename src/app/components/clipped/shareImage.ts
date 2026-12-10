import type { CardOf, ClippedRecap, RecapCard, RecapClipRef } from "@lib/clipped/types";
import { pictureUrl, roleTitles, type RecapFormat } from "./format";
import { colors, createPen, type Box, type Pen } from "./sharePen";

export type ShareShape = "wide" | "square";
export const shareSizes: Record<ShareShape, [number, number]> = { wide: [1920, 1080], square: [1200, 1200] };
export type ShareLayout = "dashboard" | "poster";
/** Printed on every picture. It leads to the viewer's own recap, so it works without publishing anything. */
export const RECAP_LINK = "clipify.us/recap";

export type ShareImages = Map<string, HTMLImageElement>;
type Source = { recap: ClippedRecap; images: ShareImages; format: RecapFormat };
type Sizes = { label: number; title: number; figure: number };
type Block = { weight: number; draw: (box: Box) => void };

const DAY_MS = 86_400_000;
const { ink, grey, onGradient, highlight, panel, track, hairline } = colors;
const find = <Id extends RecapCard["id"]>(recap: ClippedRecap, id: Id) => recap.cards.find((card): card is CardOf<Id> => card.id === id);

const peopleOf = (recap: ClippedRecap) => find(recap, "roles")?.roles.slice(0, 8) ?? [];
const crewOf = (recap: ClippedRecap) => (find(recap, "core-crew")?.names ?? find(recap, "thanks")?.names ?? []).filter((name) => recap.avatars[name]).slice(0, 9);

/** Every remote picture any of the layouts can use. */
export function shareImageUrls(recap: ClippedRecap) {
	const names = [...peopleOf(recap).flatMap((role) => role.names), ...crewOf(recap)];
	const urls = [recap.creator.avatarUrl, ...(recap.stats?.topClips.map((clip) => clip.thumbnailUrl) ?? []), ...(recap.stats?.categories.map((category) => category.artworkUrl) ?? []), ...names.map((name) => pictureUrl(recap.avatars[name], 150))];
	return [...new Set(urls.filter((url): url is string => Boolean(url)))];
}

/** The parts every layout is built from. Each one draws inside the box it gets. */
function createBlocks({ measure, line, right, fill, cover, play }: Pen, { recap, images, format }: Source, text: Sizes, onPanel = true) {
	const quiet = onPanel ? grey : onGradient;
	const number = format.number;
	const year = find(recap, "year")!;
	const heading = (value: string, x: number, y: number, limit: number) => line(value, x, y + text.label * 0.76, text.label, 500, quiet, limit);

	const face = (name: string, url: string | null | undefined, x: number, y: number, size: number) => {
		const image = url ? images.get(url) : undefined;
		if (image) return cover(image, { x, y, w: size, h: size }, size / 2);
		fill({ x, y, w: size, h: size }, onPanel ? "#2c2440" : panel, size / 2);
		const initial = name.slice(0, 1).toUpperCase();
		line(initial, x + (size - measure(initial, size * 0.5, 700)) / 2, y + size * 0.67, size * 0.5, 700, ink);
	};
	const person = (name: string, x: number, y: number, size: number) => face(name, pictureUrl(recap.avatars[name], 150), x, y, size);

	const thumbnail = (clip: RecapClipRef, box: Box, radius = 14) => {
		const image = clip.thumbnailUrl ? images.get(clip.thumbnailUrl) : undefined;
		if (image) return cover(image, box, radius);
		fill(box, track, radius);
		play(box.x + box.w / 2, box.y + box.h / 2, Math.min(52, box.h * 0.4), quiet);
	};
	const credit = (clip: RecapClipRef) => `${number(clip.views)} ${clip.views === 1 ? "view" : "views"}, by ${clip.clipperName}`;

	const first = Date.parse(recap.from);
	const offset = (new Date(first).getUTCDay() + 6) % 7;
	const length = (Date.parse(recap.to) - first) / DAY_MS + 1;
	const weeks = Math.ceil((offset + length) / 7);
	const calendar = {
		height: (width: number) => text.title + 18 + ((width + 5) / weeks) * 7 + 22,
		draw: ({ x: left, y, w }: Box) => {
			const cell = (w + 5) / weeks;
			const busiest = Math.max(...Object.values(year.days));
			line(`${number(year.streamDays)} ${year.streamDays === 1 ? "day" : "days"} with clips`, left, y + text.title * 0.76, text.title, 700, ink);
			if (busiest > 1) right(`${number(busiest)} on the best day`, left + w, y + text.title * 0.76, text.label, 500, quiet);
			const top = y + text.title + 18;
			for (let day = 0; day < length; day++) {
				const date = new Date(first + day * DAY_MS).toISOString().slice(0, 10);
				const x = left + Math.floor((day + offset) / 7) * cell;
				const count = year.days[date] ?? 0;
				const strength = count ? 0.42 + 0.58 * Math.sqrt(count / busiest) : 0;
				fill({ x, y: top + ((day + offset) % 7) * cell, w: cell - 5, h: cell - 5 }, count ? (onPanel ? `rgba(182,156,255,${strength})` : `rgba(255,255,255,${strength})`) : onPanel ? "rgba(255,255,255,.07)" : "rgba(255,255,255,.12)", 4);
				if (date.endsWith("-01")) line(format.month(date), x, top + cell * 7 + 18, 18, 500, quiet);
			}
		},
	};

	type Bar = { label: string; value: number; strong: boolean };
	const bars = (title: string, headline: string, values: Bar[]) => (box: Box) => {
		heading(title, box.x, box.y, box.w);
		line(headline, box.x, box.y + text.label + 46, 40, 700, ink, box.w);
		const labelled = values.some((bar) => bar.label);
		const top = box.y + text.label + 74;
		const base = box.y + box.h - (labelled ? 30 : 0);
		const gap = values.length > 14 ? 4 : 8;
		const w = (box.w - gap * (values.length - 1)) / values.length;
		const highest = Math.max(...values.map((bar) => bar.value), 1);
		values.forEach((bar, index) => {
			const x = box.x + index * (w + gap);
			const h = Math.max(6, (bar.value / highest) * (base - top));
			fill({ x, y: base - h, w, h }, bar.strong ? highlight : track, Math.min(7, h / 2, w / 2));
			if (bar.label) line(bar.label, x + (w - measure(bar.label, 19, 500)) / 2, base + 26, 19, 500, bar.strong ? ink : quiet);
		});
	};
	const week = find(recap, "best-night");
	const hours = find(recap, "quiet-half-hour") ?? find(recap, "rush-hour");
	const nights = week
		? bars(
				"Best night",
				format.weekday(week.best),
				week.nights.map((night) => ({ label: format.weekday(night.weekday).slice(0, 2), value: night.perDay, strong: night.weekday === week.best })),
			)
		: hours
			? bars(
					hours.id === "rush-hour" ? "Rush hour" : "Quiet time",
					format.clock(hours.minute),
					hours.bins.map((bin) => ({ label: "", value: bin.count, strong: bin.minute === hours.minute })),
				)
			: null;
	const monthly = recap.stats?.months ?? [];
	const peak = Math.max(...monthly.map((month) => month.clips));
	const top = monthly.find((month) => month.clips === peak);
	const months =
		top && monthly.filter((month) => month.clips).length >= 3
			? bars(
					"Busiest month",
					format.longMonth(`${top.month}-01`),
					monthly.map((month) => ({ label: format.month(`${month.month}-01`).slice(0, 1), value: month.clips, strong: month === top })),
				)
			: null;

	const categories = (amount: number) => {
		const shown = recap.stats?.categories.slice(0, amount) ?? [];
		if (!shown.length) return null;
		return (box: Box) => {
			heading(shown.length > 1 ? "Most clipped categories" : "Most clipped category", box.x, box.y, box.w);
			const gap = 18;
			const y = box.y + text.label + 16;
			const w = Math.min((box.w - gap * (amount - 1)) / amount, (box.y + box.h - y - 70) * 0.75);
			shown.forEach((category, index) => {
				const frame = { x: box.x + index * (w + gap), y, w, h: w / 0.75 };
				const image = category.artworkUrl ? images.get(category.artworkUrl) : undefined;
				if (image) cover(image, frame, 12);
				else {
					fill(frame, track, 12);
					category.name.split(" ").forEach((word, row) => line(word, frame.x + 12, y + 34 + row * 26, text.label, 700, ink, w - 24));
				}
				line(`${number(category.clips)} ${category.clips === 1 ? "clip" : "clips"}`, frame.x, y + frame.h + 34, text.title, 700, ink, w, 0.7);
				line(`${number(Math.round(category.averageViews))} views each`, frame.x, y + frame.h + 64, text.label, 500, quiet, w, 0.7);
			});
		};
	};

	const topClips = (amount: number) => (box: Box) => {
		const clips = recap.stats?.topClips.slice(0, amount) ?? [];
		heading(clips.length > 1 ? "Most watched clips" : "Most watched clip", box.x, box.y, box.w);
		const start = box.y + text.label + 16;
		const row = Math.min((box.y + box.h - start + 14) / amount, 118);
		clips.forEach((clip, index) => {
			const y = start + index * row;
			const h = row - 14;
			const w = (h * 16) / 9;
			thumbnail(clip, { x: box.x, y, w, h }, 10);
			line(clip.title, box.x + w + 18, y + h / 2 - 4, text.title * 0.9, 700, ink, box.w - w - 18);
			line(credit(clip), box.x + w + 18, y + h / 2 + 26, text.label * 0.9, 500, quiet, box.w - w - 18);
		});
	};

	const roles = peopleOf(recap);
	const people = (columns: number) =>
		roles.length
			? (box: Box) => {
					const rows = Math.ceil(roles.length / columns);
					const [gap, w, h] = [24, (box.w - 24 * (columns - 1)) / columns, box.h / rows];
					const size = Math.min(60, h - 14);
					roles.forEach((role, index) => {
						const x = box.x + (index % columns) * (w + gap);
						const y = box.y + Math.floor(index / columns) * h + (h - size) / 2;
						// A pair shares the room of one face, so all names start on the same line.
						if (role.names.length > 1) role.names.slice(0, 2).forEach((name, at) => person(name, x + at * size * 0.36, y + at * size * 0.36, size * 0.64));
						else person(role.names[0], x, y, size);
						const start = x + size + 14;
						const limit = x + w - start;
						line(roleTitles[role.key], start, y + size / 2 - 7, text.label * 0.95, 500, quiet, limit, 0.7);
						const all = role.names.join(" & ");
						const fits = measure(all, text.title * 0.92, 700) * 0.75 <= limit;
						line(fits ? all : role.names.length > 1 ? `${role.names[0]} +${role.names.length - 1}` : all, start, y + size / 2 + 22, text.title * 0.92, 700, ink, limit, 0.7);
					});
				}
			: null;
	const faces = (x: number, y: number, size: number) => crewOf(recap).forEach((name, index) => person(name, x + index * size * 0.78, y, size));

	const moment = find(recap, "moment");
	const crew = find(recap, "core-crew");
	const teasing = find(recap, "noob-counter");
	const stats = recap.stats;
	const minutes = Math.round((stats?.seconds ?? 0) / 60);
	const figures = [
		stats && { value: number(stats.views), lines: ["views on", "these clips"] },
		minutes >= 2 && { value: minutes >= 120 ? `${number(Math.round(minutes / 60))} h` : `${number(minutes)} min`, lines: ["of highlights", "in total"] },
		stats && stats.weekStreak >= 4 && { value: number(stats.weekStreak), lines: ["weeks in a row", "with a clip"] },
		moment && { value: number(moment.clippers), lines: ["people clipped", "one moment"] },
		crew && { value: number(crew.people), lines: [crew.people === 1 ? "person made" : "people made", "half of the clips"] },
		teasing && { value: number(teasing.count), lines: ["clip titles", "roast you"] },
	].filter((figure) => typeof figure === "object" && figure !== null);
	const figureRow = (box: Box, shown = figures) => {
		const w = (box.w - 28 * (shown.length - 1)) / shown.length;
		shown.forEach(({ value, lines }, index) => {
			const x = box.x + index * (w + 28);
			const base = box.y + text.figure * 0.72;
			line(value, x - 2, base, text.figure, 700, ink, w, 0.5);
			line(lines[0], x, base + 34, text.label, 500, quiet, w, 0.7);
			line(lines[1], x, base + 62, text.label, 500, quiet, w, 0.7);
		});
	};

	const unit = year.clips === 1 ? "clip" : "clips";
	const makers = `from ${number(year.clippers)} ${year.clippers === 1 ? "person" : "people"}`;
	return { year, unit, makers, heading, face, faces, thumbnail, credit, calendar, nights, months, categories, topClips, people, figures, figureRow };
}

const inviteWidth = ({ measure }: Pen, size: number) => size + 18 + measure(RECAP_LINK, 22, 500);
function drawInvite({ code, line }: Pen, x: number, y: number, size: number, color: string) {
	code(`https://${RECAP_LINK}`, { x, y, w: size, h: size });
	line("Get your own", x + size + 18, y + size / 2 - 5, 25, 700, ink);
	line(RECAP_LINK, x + size + 18, y + size / 2 + 25, 22, 500, color);
}

/** Splits a row between the blocks that have something to show. */
function spread(blocks: (Block | null)[], box: Box, gap: number) {
	const shown = blocks.filter((block) => block !== null);
	const total = shown.reduce((sum, block) => sum + block.weight, 0);
	let x = box.x;
	return shown.map((block) => {
		const w = ((box.w - gap * (shown.length - 1)) * block.weight) / total;
		const placed = { block, box: { ...box, x, w } };
		x += w + gap;
		return placed;
	});
}
const block = (weight: number, draw: ((box: Box) => void) | null): Block | null => (draw ? { weight, draw } : null);

type Layout = (pen: Pen, source: Source, width: number, height: number, isWide: boolean) => void;

/** Logo, name and year sit in the same place on every wide layout, so switching layouts doesn't move them. */
function drawProfile({ logo, line }: Pen, { recap }: Source, face: (name: string, url: string | null, x: number, y: number, size: number) => void, color: string, limit: number) {
	const x = 70;
	logo(x, 68, 52);
	face(recap.creator.name, recap.creator.avatarUrl, x, 152, 92);
	line(recap.creator.name, x + 112, 194, 40, 700, ink, limit - 112, 0.5);
	line(`Clipped ${recap.year}`, x + 112, 231, 26, 500, color, limit - 112);
	return x;
}

/** A profile next to separate panels, for showing as much as possible. */
const dashboard: Layout = (pen, source, width, height, isWide) => {
	const { measure, line, right, fill, logo } = pen;
	const { recap, format } = source;
	const text = isWide ? { label: 21, title: 26, figure: 50 } : { label: 19, title: 23, figure: 42 };
	const blocks = createBlocks(pen, source, text);
	const { year, unit, makers, face } = blocks;
	const total = format.number(year.clips);
	const [edge, gap, pad] = isWide ? [40, 20, 30] : [32, 16, 24];
	const inside = (box: Box): Box => ({ x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, h: box.h - pad * 2 });
	let area: Box;
	if (isWide) {
		const card = { x: edge, y: edge, w: 470, h: height - edge * 2 };
		fill(card, panel, 28);
		const { x, w } = inside(card);
		drawProfile(pen, source, face, grey, w);
		const size = Math.min(150, ((w - 130) * 100) / measure(total, 100, 700));
		line(total, x - 5, card.y + 350, size, 700, ink);
		line(unit, x + measure(total, size, 700) + 12, card.y + 350, 46, 700, ink, 130);
		line(makers, x, card.y + 394, 26, 500, grey, w);
		fill({ x, y: card.y + 428, w, h: 1.5 }, hairline);
		blocks.topClips(4)({ x, y: card.y + 456, w, h: 364 });
		fill({ x, y: card.y + card.h - 138, w, h: 1.5 }, hairline);
		drawInvite(pen, x, card.y + card.h - 112, 88, grey);
		area = { x: card.x + card.w + gap, y: edge, w: width - edge * 2 - card.w - gap, h: card.h };
	} else {
		logo(edge + 4, 28, 46);
		drawInvite(pen, width - edge - 4 - inviteWidth(pen, 84), 26, 84, onGradient);
		face(recap.creator.name, recap.creator.avatarUrl, edge + 4, 96, 80);
		line(recap.creator.name, edge + 102, 134, 38, 700, ink, 440, 0.5);
		line(`Clipped ${recap.year}`, edge + 102, 168, 25, 500, onGradient, 440);
		right(`${total} ${unit} ${makers}`, width - edge - 4, 168, 30, 700, ink);
		area = { x: edge, y: 200, w: width - edge * 2, h: height - 200 - edge };
	}

	const figures = (from: number, to: number) => {
		const shown = blocks.figures.slice(from, to);
		return shown.length ? (box: Box) => blocks.figureRow({ ...box, y: box.y + Math.max(0, (box.h - text.figure * 0.72 - 64) / 2) }, shown) : null;
	};
	const stacked = blocks.figures.length
		? (box: Box) => {
				const shown = isWide ? blocks.figures.length : Math.min(4, blocks.figures.length);
				const half = Math.ceil(shown / 2);
				const rows = [figures(0, half), figures(half, shown)].filter((row) => row !== null);
				rows.forEach((row, index) => row({ ...box, y: box.y + (index * box.h) / rows.length, h: box.h / rows.length }));
			}
		: null;
	const charts = [block(1, blocks.nights), isWide || !blocks.nights ? block(1, blocks.months) : null];
	const people = blocks.people(2);
	const covers = block(isWide && charts.some(Boolean) ? 1.5 : 1.15, blocks.categories(3));
	// A quiet year fills one tall row instead of two half-empty ones.
	const rows = [
		{ weight: 1.1, blocks: people || charts.some(Boolean) ? [covers, ...charts] : [covers, block(1, stacked)] },
		{ weight: isWide ? 0.86 : 1, blocks: people ? [block(1.45, people), block(1.1, stacked)] : charts.some(Boolean) ? [block(1, figures(0, 6))] : isWide ? [] : [block(1, blocks.topClips(3))] },
	].filter((row) => row.blocks.some(Boolean));
	const calendarHeight = blocks.calendar.height(area.w - pad * 2) + pad * 2 - 6;
	const calendar = { ...area, h: calendarHeight };
	fill(calendar, panel, 28);
	blocks.calendar.draw(inside(calendar));
	const weight = rows.reduce((sum, row) => sum + row.weight, 0);
	let y = area.y + calendarHeight + gap;
	const free = area.h - calendarHeight - gap * rows.length;
	for (const row of rows) {
		const h = (free * row.weight) / weight;
		for (const { block, box } of spread(row.blocks, { ...area, y, h }, gap)) {
			fill(box, panel, 28);
			block.draw(inside(box));
		}
		y += h + gap;
	}
};

/** Few things, very large: still readable as a small preview in a chat. */
const poster: Layout = (pen, source, width, height, isWide) => {
	const { measure, line, logo } = pen;
	const { recap, format } = source;
	const blocks = createBlocks(pen, source, { label: 26, title: 32, figure: 64 }, false);
	const { year, unit, makers, face } = blocks;
	const total = format.number(year.clips);
	const clip = recap.stats?.topClips[0];
	const edge = isWide ? 70 : 56;
	const calendarY = height - edge - blocks.calendar.height(width - edge * 2);
	blocks.calendar.draw({ x: edge, y: calendarY, w: width - edge * 2, h: 0 });
	drawInvite(pen, width - edge - inviteWidth(pen, 92), edge - 30, 92, onGradient);
	if (isWide) {
		const limit = 760;
		drawProfile(pen, source, face, onGradient, limit);
		const size = Math.min(290, (limit * 100) / measure(total, 100, 700));
		const base = 286 + size * 0.72;
		line(total, edge - size * 0.04, base, size, 700, ink);
		line(`${unit} ${makers}`, edge, base + 88, 48, 700, ink, limit);
		blocks.faces(edge, base + 114, 60);
		if (clip) {
			const w = 860;
			const x = width - edge - w;
			blocks.thumbnail(clip, { x, y: 168, w, h: 410 }, 24);
			line(clip.title, x, 622, 34, 700, ink, w);
			line(blocks.credit(clip), x, 657, 26, 500, onGradient, w);
		}
	} else {
		logo(edge, 42, 60);
		face(recap.creator.name, recap.creator.avatarUrl, edge, 150, 88);
		line(recap.creator.name, edge + 110, 190, 42, 700, ink, 560, 0.5);
		line(`Clipped ${recap.year}`, edge + 110, 227, 28, 500, onGradient, 560);
		const size = Math.min(190, 50_000 / measure(total, 100, 700));
		const base = 274 + size * 0.72;
		line(total, edge - size * 0.04, base, size, 700, ink);
		const x = edge + measure(total, size, 700) + 24;
		line(unit, x, base - 52, 60, 700, ink);
		line(makers, x, base - 6, 34, 500, ink, width - edge - x);
		if (clip) {
			const y = base + 44;
			const h = calendarY - y - 124;
			blocks.thumbnail(clip, { x: edge, y, w: width - edge * 2, h }, 24);
			line(clip.title, edge, y + h + 42, 34, 700, ink, width - edge * 2);
			line(blocks.credit(clip), edge, y + h + 76, 26, 500, onGradient, width - edge * 2);
		}
	}
};

const layouts: Record<ShareLayout, Layout> = { dashboard, poster };

export function drawShareImage(canvas: HTMLCanvasElement, { shape, layout, ...source }: Source & { shape: ShareShape; layout: ShareLayout }) {
	const [width, height] = shareSizes[shape];
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context || !find(source.recap, "year")) return;
	const pen = createPen(context);
	const background = context.createLinearGradient(0, 0, width * 0.62, height);
	background.addColorStop(0, "#9c2494");
	background.addColorStop(0.45, "#6512c4");
	background.addColorStop(1, "#4300d2");
	pen.fill({ x: 0, y: 0, w: width, h: height }, background);
	for (let at = 80; at < width; at += 80) pen.fill({ x: at, y: 0, w: 1, h: height }, "rgba(255,255,255,.055)");
	for (let at = 80; at < height; at += 80) pen.fill({ x: 0, y: at, w: width, h: 1 }, "rgba(255,255,255,.055)");
	layouts[layout](pen, source, width, height, shape === "wide");
}
