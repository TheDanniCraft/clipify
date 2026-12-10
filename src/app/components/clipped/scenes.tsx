"use client";
import { memo, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { IconPlayerPlayFilled, IconToolsKitchen2 } from "@tabler/icons-react";
import LocalizedDate from "@components/localizedDate";
import type { CardOf, ClippedRecap } from "@lib/clipped/types";
import ClipPile, { type FallingClip } from "./clipPile";
import ClipStage, { type ClipPlayback } from "./clipStage";
import { useRecapFormat } from "./format";
import { usePlayback } from "@/app/hooks/usePlayback";
import { ClipFeed, ClipToast, Frame, Later, Person, Reveal, Strong, step } from "./parts";
import { highlightsTiming, momentMarks, noobTiming, quietTiming, rushTiming, warmUpSweep, warmUpTiming, yearTiming } from "./timing";
import styles from "./clipped.module.css";

const DAY_MS = 86_400_000;

/** Evenly scattered but repeatable, so a replay looks the same. */
const scatter = (index: number, salt: number) => (Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453) % 1;
const { start: YEAR_START, length: YEAR_LENGTH, flight: FLIGHT } = yearTiming;

/** It never changes after it was drawn: all movement is CSS, while the number above counts on its own. */
const Calendar = memo(function Calendar({ card, recap, days }: { card: CardOf<"year">; recap: ClippedRecap; days: string[] }) {
	const format = useRecapFormat();
	const weeks = useMemo(() => {
		const first = Date.parse(recap.from);
		const last = Date.parse(recap.to);
		const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;
		return Array.from({ length: Math.floor((last - start) / (7 * DAY_MS)) + 1 }, (_, week) =>
			Array.from({ length: 7 }, (_, day) => {
				const time = start + (week * 7 + day) * DAY_MS;
				return time < first || time > last ? null : new Date(time).toISOString().slice(0, 10);
			}),
		);
	}, [recap.from, recap.to]);
	const order = new Map(days.map((day, index) => [day, index]));
	const gap = YEAR_LENGTH / days.length;
	const busiest = Math.max(...Object.values(card.days));
	return (
		<div role='img' aria-label={`A calendar of ${recap.year} with ${days.length} days that have clips`} className={`grid w-full grid-cols-[repeat(27,minmax(0,1fr))] gap-x-[3px] gap-y-4 md:auto-cols-fr md:grid-flow-col md:grid-cols-none md:gap-1`}>
			{weeks.map((week, column) => {
				const month = week.find((day) => day?.endsWith("-01"));
				return (
					<div key={column} className='grid content-start gap-[3px] md:gap-1'>
						<span className='h-5 w-0 whitespace-nowrap text-xs text-muted md:h-7 md:text-sm'>{month ? format.month(month) : null}</span>
						{week.map((day, row) => {
							const index = day ? order.get(day) : undefined;
							if (!day || index === undefined) return <span key={row} className={`aspect-square rounded-[2px] md:rounded-sm ${day ? "bg-default" : ""}`} />;
							const title = card.titles[day];
							const variables = { "--land": `${Math.round(YEAR_START + FLIGHT + index * gap)}ms`, "--flight": `${FLIGHT}ms`, "--dx": `${Math.round(scatter(index, 1) * (column > 40 ? 16 : 30) - (column > 40 ? 14 : 0))}vw`, "--dy": `${Math.round(30 + Math.abs(scatter(index, 2)) * 22)}vh`, "--turn": `${Math.round(scatter(index, 3) * 24)}deg`, "--lit": `color-mix(in oklab, var(--accent) ${35 + Math.round((card.days[day] / busiest) * 65)}%, var(--default))` } as CSSProperties;
							return (
								<span key={row} className='relative aspect-square' style={variables}>
									<span className={`absolute inset-0 rounded-[2px] md:rounded-sm ${styles.day}`} />

									<span aria-hidden='true' className={`absolute left-1/2 top-1/2 z-10 flex h-9 w-max max-w-40 items-center gap-2 rounded-lg bg-accent px-3 text-accent-foreground md:h-11 md:max-w-60 md:px-4 ${styles.flyer}`}>
										<IconPlayerPlayFilled className='size-4 shrink-0' />
										<span className='truncate text-sm font-semibold md:text-base'>{title}</span>
									</span>
								</span>
							);
						})}
					</div>
				);
			})}
		</div>
	);
});

function ClipCount({ card, days }: { card: CardOf<"year">; days: string[] }) {
	const format = useRecapFormat();
	const gap = YEAR_LENGTH / days.length;
	const landed = usePlayback(days.length, gap, YEAR_START + FLIGHT - gap);
	return format.number(days.slice(0, landed).reduce((total, day) => total + card.days[day], 0));
}

/** Every day with clips has one flying in. Its day lights up when it lands, and the total counts along. */
export function Year({ card, recap }: { card: CardOf<"year">; recap: ClippedRecap }) {
	const format = useRecapFormat();
	const days = useMemo(() => Object.keys(card.days).sort(), [card.days]);
	const isOver = usePlayback(1, 1, YEAR_START + FLIGHT + YEAR_LENGTH) === 1;
	return (
		<Frame
			title={
				<>
					<Strong>
						<span className='tabular-nums' aria-hidden='true'>
							<ClipCount card={card} days={days} />
						</span>
						<span className='sr-only'>{format.number(card.clips)}</span> {card.clips === 1 ? "clip" : "clips"}
					</Strong>{" "}
					from {format.number(card.clippers)} {card.clippers === 1 ? "person" : "people"}
				</>
			}
			lead={
				<>
					On {format.number(card.streamDays)} {card.streamDays === 1 ? "day" : "days"} between <LocalizedDate value={recap.from} timeZone='UTC' /> and <LocalizedDate value={recap.to} timeZone='UTC' />.{card.firstTimers ? ` ${format.number(card.firstTimers)} ${card.firstTimers === 1 ? "person" : "people"} clipped you for the very first time.` : ""}
				</>
			}
		>
			<div data-flying={isOver ? undefined : true}>
				<Calendar card={card} recap={recap} days={days} />
			</div>
		</Frame>
	);
}

type Bar = { key: number; count: number; tick?: string; accent?: boolean; grown: boolean; marker?: ReactNode };
/** With `seek` (0 to 1) a playhead crosses the chart, and accented bars stay grey until it has marked them. */
export function Bars({ bars, label, readout, seek, children }: { bars: Bar[]; label: string; readout?: ReactNode; seek?: number; children?: ReactNode }) {
	const highest = Math.max(...bars.map((bar) => bar.count), 1);
	return (
		<div className='space-y-2'>
			{readout}
			<div role='img' aria-label={label} className='relative isolate flex h-52 md:h-72'>
				{children}
				{seek && seek < 1 ? <span className='absolute bottom-6 top-0 z-10 w-[3px] rounded-full bg-foreground' style={{ left: `${seek * 100}%` }} /> : null}
				{bars.map((bar, index) => (
					<div key={bar.key} className='flex h-full min-w-0 flex-1 flex-col'>
						<div className='relative min-h-0 flex-1'>
							{(bar.accent && seek !== undefined ? ["bg-[var(--bar)]", "bg-accent"] : [bar.accent ? "bg-accent" : "bg-[var(--bar)]"]).map((colour, layer) => (
								// The accent lies on top and is uncovered exactly as far as the playhead has come.
								<span key={colour} className='absolute inset-0 flex items-end px-0.5 md:px-1' style={layer ? { clipPath: `inset(0 ${100 - Math.min(1, Math.max(0, seek! * bars.length - index)) * 100}% 0 0)` } : undefined}>
									<span className={`w-full rounded-t-md ${styles.bar} ${colour}`} data-grown={bar.grown} style={{ height: `${Math.max(1.5, (bar.count / highest) * 100)}%` }} />
								</span>
							))}
							{bar.marker ? (
								<span className='absolute inset-x-0 flex justify-center' style={{ bottom: `calc(${(bar.count / highest) * 100}% + 0.75rem)` }}>
									{bar.marker}
								</span>
							) : null}
						</div>
						<span className='h-6 whitespace-nowrap px-0.5 pt-2 text-xs text-muted tabular-nums md:text-sm'>{bar.tick}</span>
					</div>
				))}
			</div>
		</div>
	);
}

const Readout = ({ children, isLive = false }: { children: ReactNode; isLive?: boolean }) => (
	<p aria-hidden='true' className='flex items-center gap-2 text-2xl font-semibold tabular-nums'>
		{isLive ? <span className={`size-2.5 rounded-full bg-danger ${styles.live}`} /> : null}
		{children}
	</p>
);

const uptime = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60].map((value) => String(value).padStart(2, "0")).join(":");

/** First the whole stream stands there in grey. Then the playhead marks the stretch with half of the clips, and only then the text gives it away. */
export function WarmUp({ card }: { card: CardOf<"warm-up"> }) {
	const format = useRecapFormat();
	const { bins, from, to } = card;
	const { steps, tick, perBar, start } = warmUpTiming;
	const standing = usePlayback(bins.length, perBar, start);
	const played = usePlayback(steps, tick, warmUpSweep(bins.length));
	const position = (bins.length * played) / steps;
	// Twitch only tells the stream time of clips whose stream was still online.
	const known = card.total < card.clips ? `For ${format.number(card.total)} of your ${format.number(card.clips)} clips we know how far into the stream they were made. Half of those came` : `Half of your ${format.number(card.total)} clips came`;
	const early = card.earlyClips ? `Only ${format.number(card.earlyClips)} came` : "Not a single one came";
	return (
		<Frame
			title={
				<>
					Clip time starts{" "}
					<Reveal isReady={position > from} hint='?? hours in'>
						{format.number(from / 2)} {from > 2 ? "hours" : "hour"} in
					</Reveal>
				</>
			}
			lead={<Later isReady={position >= to}>{`${known} between ${format.offset(from * 1800)} and ${format.offset(to * 1800)} into a stream.${card.earlyClips / card.total < 0.1 ? ` ${early} in the first 30 minutes.` : ""}`}</Later>}
		>
			<Bars
				seek={played / steps}
				label='Clips by time since the stream started'
				readout={
					<div className='max-md:pb-6'>
						<Readout isLive={played < steps}>{uptime(position * 1800)}</Readout>
					</div>
				}
				bars={bins.map((count, index) => ({ key: index, count, accent: index >= from && index < to, grown: index < standing, tick: index % 2 ? undefined : `${index / 2} h` }))}
			>
				{position > from ? (
					<span className='absolute bottom-6 top-0 -z-10 rounded-t-xl bg-accent-soft' style={{ left: `${(from / bins.length) * 100}%`, width: `${((Math.min(position, to) - from) / bins.length) * 100}%` }}>
						{position >= to ? <span className={`absolute bottom-full left-0 whitespace-nowrap pb-1 font-semibold text-accent-soft-foreground ${styles.pop}`}>Clip time</span> : null}
					</span>
				) : null}
			</Bars>
		</Frame>
	);
}

const { run: RUN, hold: HOLD, settle: SETTLE, tick: TICK, start: START } = highlightsTiming;
/** The day or two that a year has on top belong to the last one. */
const WEEKS = 52;

type HighlightStop = { peak: CardOf<"highlights">["peaks"][number]; week: number };

/**
 * Every clip of the year drops in, in the order they were made, and piles up in its week. That
 * stops for a moment at the nights that stood out and ends on the biggest of them.
 */
export function Highlights({ card, recap }: { card: CardOf<"highlights">; recap: ClippedRecap }) {
	const { weeks, stops, clips } = useMemo(() => {
		const first = Date.parse(recap.from);
		const weekOf = (day: string) => Math.min(WEEKS - 1, Math.floor((Date.parse(day) - first) / (7 * DAY_MS)));
		const stops: HighlightStop[] = card.peaks.map((peak) => ({ peak, week: weekOf(peak.day) })).sort((a, b) => a.week - b.week);
		const waited = (week: number) => HOLD * stops.filter((stop) => stop.week < week).length;
		const weeks = Array.from({ length: WEEKS }, (_, week) => {
			const days = Array.from({ length: 7 }, (_, day) => new Date(first + (week * 7 + day) * DAY_MS).toISOString().slice(0, 10));
			return { last: week === WEEKS - 1 ? recap.to : days[6], month: days.find((day) => day.endsWith("-01")), clips: 0, at: ((week + 1) / WEEKS) * RUN + waited(week) };
		});
		for (const night of card.nights) weeks[weekOf(night.day)].clips += night.clips;
		const peaks = new Set(card.peaks.map((peak) => peak.day));
		const placed = weeks.map(() => 0);
		const clips = card.nights.flatMap((night) => {
			const week = weekOf(night.day);
			const isPeak = peaks.has(night.day);
			return Array.from({ length: night.clips }, () => ({ column: week, isPeak, at: START + TICK * (waited(week) + ((week + ++placed[week] / weeks[week].clips) / WEEKS) * RUN) }));
		});
		return { weeks, stops, clips };
	}, [card, recap.from, recap.to]);
	const end = RUN + HOLD * stops.length + SETTLE;
	const played = usePlayback(end, TICK, START);
	const reached = weeks.findLastIndex((week) => week.at <= played) + 1;
	const shown = played === end ? stops.find(({ peak }) => peak === card.peaks[0]) : stops.findLast(({ week }) => week < reached);
	return <HighlightsAt card={card} weeks={weeks} clips={clips} reached={reached} shown={shown} />;
}

/** Only draws again when another week is in. The clock above ticks far more often. */
const HighlightsAt = memo(function HighlightsAt({ card, weeks, clips, reached, shown }: { card: CardOf<"highlights">; weeks: { last: string; month?: string; clips: number }[]; clips: FallingClip[]; reached: number; shown?: HighlightStop }) {
	const format = useRecapFormat();
	const [top] = card.peaks;
	const counted = weeks.slice(0, reached).reduce((total, week) => total + week.clips, 0);
	const until = weeks[reached - 1]?.last ?? "";
	const x = shown ? ((shown.week + 0.5) / WEEKS) * 100 : 0;
	return (
		<Frame
			title={
				<>
					Your biggest night was{" "}
					<Reveal isReady={Boolean(until) && top.day <= until} hint={format.date(top.day).replace(/\d/g, "?")}>
						<LocalizedDate value={top.day} timeZone='UTC' />
					</Reveal>
				</>
			}
			lead='Every block is one clip, stacked by week. Your biggest nights are purple.'
			aside={<ClipFeed className={`h-40 lg:h-64 ${styles.feed}`} clips={card.feed.filter((clip) => clip.day <= until).map((clip) => ({ id: clip.id, title: clip.title, detail: clip.clipperName }))} />}
		>
			<div className='space-y-2'>
				<Readout>
					{format.number(counted)} {counted === 1 ? "clip" : "clips"}
				</Readout>
				<div className='h-52 md:h-64'>
					<ClipPile clips={clips} columns={WEEKS} label={`${format.number(clips.length)} clips, stacked by week. The biggest night had ${format.number(top.clips)}.`} />
				</div>
				<div aria-hidden='true' className='flex h-5 text-xs text-muted md:text-sm'>
					{weeks.map((week) => (
						<span key={week.last} className='w-0 flex-1 whitespace-nowrap'>
							{week.month ? format.month(week.month) : null}
						</span>
					))}
				</div>
				<div className='relative h-14 overflow-x-clip'>
					{shown ? (
						<div key={shown.week} className={`absolute top-1 max-w-[80%] ${x > 50 ? "text-right" : ""} ${styles.pop}`} style={x > 50 ? { right: `${100 - x}%` } : { left: `${x}%` }}>
							<p className='truncate text-lg font-semibold leading-snug tabular-nums'>
								<LocalizedDate value={shown.peak.day} timeZone='UTC' />, {format.number(shown.peak.clips)} {shown.peak.clips === 1 ? "clip" : "clips"}
							</p>
							<p className='truncate text-sm text-muted'>Most watched: {shown.peak.title}</p>
						</div>
					) : null}
				</div>
			</div>
		</Frame>
	);
});

/** The clock walks through the evening and stops for a moment where the clips stop. */
export function QuietHalfHour({ card }: { card: CardOf<"quiet-half-hour"> }) {
	const format = useRecapFormat();
	const quiet = card.bins.findIndex((bin) => bin.minute === card.minute);
	const { pause, tick, start } = quietTiming;
	const played = usePlayback(card.bins.length + pause, tick, start);
	const current = played <= quiet + 1 ? played : Math.max(quiet + 1, played - pause);
	const shown = card.bins[Math.max(0, Math.min(current, card.bins.length) - 1)];
	return (
		<Frame
			title={
				<>
					Your clips go quiet at{" "}
					<Reveal isReady={current > quiet} hint={format.clock(card.minute).replace(/\d/g, "?")}>
						{format.clock(card.minute)}
					</Reveal>
				</>
			}
			lead={<Later isReady={current > quiet}>{`${format.number(card.count)} clips in that half hour, against ${format.number(card.before)} before it and ${format.number(card.after)} after. It happens on ${format.list(card.weekdays.map(format.weekday))} alike.`}</Later>}
		>
			<Bars
				label='Clips by time of day'
				readout={<Readout>{format.clock(shown.minute)}</Readout>}
				bars={card.bins.map((bin, index) => ({
					key: bin.minute,
					count: bin.count,
					accent: index === quiet,
					grown: index < current,
					tick: bin.minute % 60 || index === card.bins.length - 1 ? undefined : format.clock(bin.minute),
					marker:
						index === quiet && current > quiet ? (
							<span className={`flex flex-col items-center gap-1 text-sm text-accent-soft-foreground ${styles.pop}`}>
								<IconToolsKitchen2 className={`size-7 md:size-10 ${styles.wiggle}`} aria-hidden='true' />
								<span className='whitespace-nowrap max-md:hidden'>Dinner?</span>
							</span>
						) : undefined,
				}))}
			/>
		</Frame>
	);
}

export function RushHour({ card }: { card: CardOf<"rush-hour"> }) {
	const format = useRecapFormat();
	const played = usePlayback(card.bins.length, rushTiming.tick, rushTiming.start);
	const isFound = card.bins.findIndex((bin) => bin.minute === card.minute) < played;
	return (
		<Frame
			title={
				<>
					Things happen at{" "}
					<Reveal isReady={isFound} hint={format.clock(card.minute).replace(/\d/g, "?")}>
						{format.clock(card.minute)}
					</Reveal>
				</>
			}
			lead={<Later isReady={isFound}>{`${format.number(card.count)} clips were made between ${format.clock(card.minute)} and ${format.clock(card.minute + 15)}, more than in any other quarter of an hour.`}</Later>}
		>
			<Bars label='Clips by time of day' readout={<Readout>{format.clock(card.bins[Math.max(0, played - 1)].minute)}</Readout>} bars={card.bins.map((bin, index) => ({ key: bin.minute, count: bin.count, accent: bin.minute === card.minute, grown: index < played, tick: bin.minute % 120 ? undefined : format.clock(bin.minute) }))} />
		</Frame>
	);
}

/** The clip's own clock runs the card: people appear along it in the order and rhythm they pressed clip. */
export function Moment({ card, recap, playback }: { card: CardOf<"moment">; recap: ClippedRecap; playback: ClipPlayback }) {
	const format = useRecapFormat();
	const takes = card.takes.slice(0, 5);
	const marks = momentMarks(card, takes.length);
	const [reached, setReached] = useState(0);
	const follow = (progress: number) => setReached((before) => Math.max(before, progress));
	const shown = takes.filter((_, index) => reached >= marks[index]);
	return (
		<Frame
			title={
				<>
					One moment, <Strong>{format.number(card.clippers)} people hit clip</Strong>
				</>
			}
			lead={
				<>
					<LocalizedDate value={card.clip.createdAt} showTime timeZone={recap.timeZone} />. This is what they called it.
				</>
			}
		>
			<div className='grid items-start gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-cols-[minmax(0,42rem)_minmax(0,1fr)] lg:gap-10'>
				<div className={`min-w-0 ${styles.rise}`} style={step(1)}>
					<ClipStage clip={card.clip} playback={playback} marks={marks} onProgress={follow} />
				</div>
				<div className='min-w-0'>
					<ul className='min-h-[24rem]'>
						{shown.map((take) => (
							<li key={take.clipperName}>
								<ClipToast person={<Person name={take.clipperName} avatars={recap.avatars} />} title={take.title} detail={`${take.clipperName}, ${take.after ? `${format.number(take.after)} seconds later` : "first"}`} />
							</li>
						))}
					</ul>
				</div>
			</div>
		</Frame>
	);
}

function Marked({ title, word }: { title: string; word: string }) {
	const at = title.toLowerCase().indexOf(word.toLowerCase());
	if (at < 0) return title;
	return (
		<>
			{title.slice(0, at)}
			<mark className='rounded bg-accent px-1 text-accent-foreground'>{title.slice(at, at + word.length)}</mark>
			{title.slice(at + word.length)}
		</>
	);
}

/** Clip titles roll in one by one, and the counter moves the moment each of them has landed. */
export function NoobCounter({ card }: { card: CardOf<"noob-counter"> }) {
	const format = useRecapFormat();
	const { start, interval, landing } = noobTiming(card.titles.length);
	const played = usePlayback(card.titles.length, interval, start);
	const landed = usePlayback(card.titles.length, interval, start + landing);
	const counted = landed ? card.titles[landed - 1].nth : 0;
	return (
		<div className={`m-auto grid w-full items-center gap-8 lg:grid-cols-2 lg:gap-16 ${styles.page}`}>
			<div className='space-y-4'>
				<p key={counted} aria-hidden='true' className={`origin-left text-8xl font-bold leading-none tracking-tight text-accent-soft-foreground tabular-nums md:text-[12rem] ${styles.bump}`}>
					{format.number(counted)}
				</p>
				<h2 className={`text-balance text-4xl font-bold leading-[1.05] tracking-tight md:text-5xl ${styles.rise}`}>
					<span className='sr-only'>{format.number(card.count)} </span>clip titles with {format.either(card.words.map((word) => `“${word}”`))} in them
				</h2>
				<p className={`text-lg text-muted md:text-xl ${styles.rise}`} style={step(1)}>
					We&apos;re sure they meant the other team.
				</p>
			</div>
			<ClipFeed landing={landing} className={`h-[calc(var(--stage)*0.85)] max-lg:h-72 ${styles.feed}`} clips={card.titles.slice(0, played).map((entry) => ({ id: entry.id, title: <Marked title={entry.title} word={entry.word} />, detail: entry.clipperName }))} />
		</div>
	);
}
