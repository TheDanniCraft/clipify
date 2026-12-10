"use client";
import { type CSSProperties } from "react";
import { Card } from "@heroui/react";
import LocalizedDate from "@components/localizedDate";
import type { CardOf, ClippedRecap, RecapCard } from "@lib/clipped/types";
import ClipStage, { type ClipPlayback } from "./clipStage";
import { useRecapFormat } from "./format";
import Awards, { type Quiz } from "./awards";
import CountUp from "@components/countUp";
import { Frame, Person, Strong, step } from "./parts";
import { Highlights, Moment, NoobCounter, QuietHalfHour, RushHour, WarmUp, Year } from "./scenes";
import { bestNightTiming, concentrationTiming, crewTiming, growthTiming } from "./timing";
import styles from "./clipped.module.css";

function Opener({ card, recap, playback }: { card: CardOf<"opener">; recap: ClippedRecap; playback: ClipPlayback }) {
	const format = useRecapFormat();
	return (
		<div className={`m-auto grid w-full items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,44rem)] lg:gap-14 ${styles.page}`}>
			<div className='min-w-0 space-y-5'>
				<h2 className={`text-balance text-5xl font-bold leading-none tracking-tight xl:text-7xl ${styles.rise}`}>
					<span className='block break-words'>{recap.creator.name}</span>
					<Strong>{recap.year}, clipped</Strong>
				</h2>
				<p className={`text-lg text-muted md:text-xl ${styles.rise}`} style={step(2)}>
					It starts with the clip people watched most.
				</p>
			</div>
			<div className={`min-w-0 space-y-4 ${styles.rise}`} style={step(1)}>
				<ClipStage clip={card.clip} playback={playback} />
				<div>
					<p className='break-words text-xl font-semibold md:text-2xl'>{card.clip.title}</p>
					<p className='text-muted tabular-nums'>
						{format.number(card.clip.views)} {card.clip.views === 1 ? "view" : "views"}, clipped by {card.clip.clipperName} on <LocalizedDate value={card.clip.createdAt} timeZone={recap.timeZone} />
					</p>
				</div>
			</div>
		</div>
	);
}

function FirstYear({ card, recap, playback }: { card: CardOf<"first-year">; recap: ClippedRecap; playback: ClipPlayback }) {
	return (
		<Frame title='This was your first year of clips' lead='And this is the one that started it.'>
			<div className={`max-w-3xl space-y-3 ${styles.rise}`} style={step(2)}>
				<ClipStage clip={card.firstClip} playback={playback} />
				<p>
					{card.firstClip.title}, <LocalizedDate value={card.firstClip.createdAt} timeZone={recap.timeZone} />
				</p>
			</div>
		</Frame>
	);
}

function Growth({ card, recap }: { card: CardOf<"growth">; recap: ClippedRecap }) {
	const format = useRecapFormat();
	const times = card.clips[1] / card.clips[0];
	const rows = [
		{ label: "Clips", values: card.clips },
		{ label: "People clipping", values: card.clippers },
	].filter(({ values }) => values[1] > values[0]);
	return (
		<Frame
			title={
				times >= 1.5 ? (
					<>
						<Strong>{format.decimal(times)} times</Strong> the clips of last year
					</>
				) : (
					<>
						<Strong>{format.number(card.clippers[1] - card.clippers[0])} more people</Strong> clipped you than last year
					</>
				)
			}
		>
			<div className='grid gap-8 md:gap-10'>
				{rows.map((row, index) => (
					<div key={row.label} className='space-y-3'>
						<p className='text-lg font-semibold'>{row.label}</p>
						{row.values.map((value, side) => (
							<div key={side} className='grid grid-cols-[3rem_1fr_4rem] items-center gap-3 tabular-nums'>
								<span className='text-muted'>{recap.year - 1 + side}</span>
								<span className={`h-8 rounded-md md:h-12 ${side ? "bg-accent" : "bg-[var(--bar)]"} ${styles.growRight}`} style={{ ...step(index * 2 + side), width: `${Math.max(1, (value / Math.max(...row.values)) * 100)}%` }} />
								<span className='text-right text-xl font-semibold md:text-2xl'>
									<CountUp value={value} duration={growthTiming.count} delay={growthTiming.delay + index * growthTiming.row} />
								</span>
							</div>
						))}
					</div>
				))}
			</div>
		</Frame>
	);
}

function BestNight({ card }: { card: CardOf<"best-night"> }) {
	const format = useRecapFormat();
	// Blocks never change their size. Busy channels get more clips per block, so ten always are enough.
	const busiest = Math.max(...card.nights.map((night) => night.perDay));
	const scale = 10 ** Math.floor(Math.log10(Math.max(1, busiest / 10)));
	const unit = [1, 2, 5, 10].map((factor) => factor * scale).find((size) => busiest / size <= 10)!;
	return (
		<Frame
			title={
				<>
					<span className='block'>{format.weekday(card.most)} shows up most.</span>
					<Strong>{format.weekday(card.best)} is when it happens.</Strong>
				</>
			}
			lead={`Each block is ${unit === 1 ? "one clip" : `${format.number(unit)} clips`} on an average night.`}
		>
			<div className='grid gap-3 md:gap-3.5'>
				{card.nights.map((night, row) => (
					<div key={night.weekday} className={`grid grid-cols-[3rem_1fr] items-center gap-x-4 md:grid-cols-[9rem_1fr] lg:grid-cols-[9rem_1fr_15rem] ${night.days ? "" : "text-muted"}`}>
						<p className='text-lg font-semibold md:text-xl'>
							<span className='md:hidden' aria-hidden='true'>
								{format.weekday(night.weekday).slice(0, 3)}
							</span>
							<span className='max-md:sr-only'>{format.weekday(night.weekday)}</span>
						</p>
						<div className='flex h-4 min-w-0 gap-1 md:h-6 md:gap-1.5 xl:h-9' aria-hidden='true'>
							{Array.from({ length: night.days ? Math.max(1, Math.ceil(night.perDay / unit - 0.05)) : 0 }, (_, index) => (
								<span key={index} className={`h-full w-[1.375rem] shrink-0 overflow-hidden rounded-sm bg-default md:w-10 md:rounded-md xl:w-16 ${styles.pop}`} style={{ animationDelay: `${bestNightTiming.start + row * bestNightTiming.perRow + index * bestNightTiming.perClip}ms` }}>
									<span className={`block h-full ${night.weekday === card.best ? "bg-accent" : "bg-[var(--bar)]"}`} style={{ width: `${Math.min(1, Math.max(0.12, night.perDay / unit - index)) * 100}%` }} />
								</span>
							))}
						</div>
						<p className='text-right text-muted tabular-nums max-lg:col-start-2 max-lg:text-left max-md:text-sm'>
							{night.days ? (
								<>
									<span className='font-semibold text-foreground'>{format.decimal(night.perDay)} clips</span> a night, {format.number(night.days)} {night.days === 1 ? "night" : "nights"}
								</>
							) : (
								"No clips"
							)}
						</p>
					</div>
				))}
			</div>
		</Frame>
	);
}

/** Two equal facts side by side; the one the headline is about gets the accent. */
function Compare({ sides }: { sides: { label: string; value: number; unit: string; detail?: string; artworkUrl?: string | null; strong: boolean }[] }) {
	return (
		<div className='grid gap-4 md:grid-cols-2'>
			{sides.map((side, index) => (
				<div key={side.label} className={styles.rise} style={step(index + 2)}>
					<Card className='h-full'>
						<Card.Content className='relative gap-1 md:p-6'>
							{/* eslint-disable-next-line @next/next/no-img-element -- Twitch box art is remote and already small. */}
							{side.artworkUrl ? <img src={side.artworkUrl} alt='' className='absolute right-4 top-4 h-36 rounded-xl md:h-56' /> : null}
							<p className='text-lg'>{side.label}</p>
							<p className={`py-2 text-7xl font-bold leading-none tracking-tight tabular-nums md:text-9xl ${side.strong ? "text-accent-soft-foreground" : ""}`}>
								<CountUp value={side.value} />
							</p>
							<p className='text-lg'>{side.unit}</p>
							{side.detail ? <p className='text-muted'>{side.detail}</p> : null}
						</Card.Content>
					</Card>
				</div>
			))}
		</div>
	);
}

function CategoryGap({ card }: { card: CardOf<"category-gap"> }) {
	const format = useRecapFormat();
	return (
		<Frame
			title={
				<>
					<span className='block'>You get clipped in {card.usual.name}.</span>
					<Strong>You get watched in {card.gap.name}.</Strong>
				</>
			}
		>
			<Compare sides={[card.usual, card.gap].map((category) => ({ label: category.name, value: Math.round(category.averageViews), unit: "views per clip", detail: `${format.number(category.clips)} clips this year`, artworkUrl: category.artworkUrl, strong: category === card.gap }))} />
		</Frame>
	);
}

function Concentration({ card }: { card: CardOf<"concentration"> }) {
	const format = useRecapFormat();
	const title =
		card.share < 0.3 ? (
			<>
				<span className='block'>Not one viral clip.</span>
				<Strong>A whole year of them.</Strong>
			</>
		) : card.share < 0.6 ? (
			"A few big ones, and plenty behind them"
		) : (
			"Ten clips carried the year"
		);
	const top = card.topViews.reduce((total, views) => total + views, 0);
	const rest = card.views - top;
	return (
		<Frame title={title} lead={`All your clips together got ${format.number(card.views)} views.`}>
			<div className='space-y-8'>
				{[
					{ label: "Your ten most watched clips", views: top, isTop: true },
					{ label: `The other ${format.number(card.clips - card.topViews.length)} clips`, views: rest, isTop: false },
				].map((row, index) => (
					<div key={row.label} className='space-y-3'>
						<div className={`flex flex-wrap items-baseline justify-between gap-x-4 ${styles.rise}`} style={step(index * 2 + 2)}>
							<p className='text-lg font-semibold md:text-xl'>{row.label}</p>
							<p className='text-lg text-muted tabular-nums md:text-xl'>
								<span className='font-semibold text-foreground'>{format.percent(row.views / card.views)}</span>, {format.number(row.views)} views
							</p>
						</div>
						<div className='flex h-14 gap-0.5 overflow-hidden rounded-lg md:h-20' style={{ width: `${Math.max(1, (row.views / Math.max(top, rest)) * 100)}%` }}>
							{row.isTop ? (
								card.topViews.map((views, place) => <span key={place} className={`h-full min-w-0.5 bg-accent ${styles.column}`} style={{ flex: `${views} 0 0`, "--at": `${concentrationTiming.start + place * concentrationTiming.perClip}ms` } as CSSProperties} />)
							) : (
								<span className={`h-full w-full bg-[var(--bar)] ${styles.spread}`} style={{ animationDelay: `${concentrationTiming.start + card.topViews.length * concentrationTiming.perClip}ms`, animationDuration: `${concentrationTiming.rest}ms` }} />
							)}
						</div>
					</div>
				))}
			</div>
		</Frame>
	);
}

/** A small crew is introduced by name. A large one becomes a wall of faces that gets denser as it grows. */
function CoreCrew({ card, recap }: { card: CardOf<"core-crew">; recap: ClippedRecap }) {
	const format = useRecapFormat();
	const named = card.names.length <= 24;
	const unseen = card.people - card.names.length;
	const face = named ? "mx-auto size-12 md:size-16" : card.names.length <= 80 ? "size-9 text-xs md:size-12" : "size-6 text-[0.5rem] md:size-9 md:text-xs";
	const { start, interval, others } = crewTiming(card.names.length);
	return (
		<Frame
			title={
				<>
					<Strong>{card.people === 1 ? "One person" : `${format.number(card.people)} people`}</Strong> made half of your clips
				</>
			}
			lead={`${format.number(card.clips)} of the ${format.number(card.total)} clips from your community are theirs.`}
		>
			<div className='space-y-6 md:space-y-8'>
				<ul className={`flex flex-wrap ${named ? "gap-x-2 gap-y-4 md:gap-x-3" : "items-center gap-1.5 md:gap-2"}`}>
					{card.names.map((name, index) => (
						<li key={name} className={`${named ? "w-[4.5rem] md:w-24" : ""} ${styles.pop}`} style={{ animationDelay: `${Math.round(start + index * interval)}ms` }}>
							<Person name={name} avatars={recap.avatars} large={named} className={`ring-2 ring-accent ${face}`} />
							<p className={named ? "mt-2 truncate text-center text-sm" : "sr-only"}>{name}</p>
						</li>
					))}
					{unseen > 0 ? (
						<li className={`px-2 text-xl font-semibold tabular-nums ${styles.pop}`} style={{ animationDelay: `${Math.round(others - 300)}ms` }}>
							+{format.number(unseen)}
						</li>
					) : null}
				</ul>
				{card.others.length ? (
					<div className={`space-y-3 ${styles.rise}`} style={{ animationDelay: `${Math.round(others)}ms` }}>
						<p className='text-muted'>The other half came from {format.number(card.clippers - card.people)} more</p>
						<div aria-hidden='true' className={`flex flex-wrap items-center gap-1.5 overflow-hidden ${card.names.length > 24 ? "max-h-8" : "max-h-40 md:max-h-48"}`}>
							{card.others.map((name) => (
								<Person key={name} name={name} avatars={recap.avatars} className='size-7 text-xs opacity-70 md:size-8' />
							))}
						</div>
					</div>
				) : null}
			</div>
		</Frame>
	);
}

function Thanks({ card, recap }: { card: CardOf<"thanks">; recap: ClippedRecap }) {
	const format = useRecapFormat();
	const rolls = card.names.length > 24;
	const names = (hidden: boolean) => (
		<ul aria-hidden={hidden || undefined} className='columns-2 gap-8 pb-10 md:columns-3 lg:columns-4'>
			{card.names.map((name, index) => (
				<li key={`${name}-${index}`} className='truncate py-1.5 text-lg font-medium md:text-2xl'>
					{name}
				</li>
			))}
		</ul>
	);
	return (
		<Frame
			title={
				<>
					<Strong>
						{format.number(card.names.length)} {card.names.length === 1 ? "person" : "people"}
					</Strong>{" "}
					kept {recap.year} for you
				</>
			}
			lead={`${format.number(card.clips)} ${card.clips === 1 ? "moment" : "moments"} someone else thought ${card.clips === 1 ? "was" : "were"} worth saving. Thank you.`}
		>
			<div className={rolls ? `h-[calc(var(--stage)*0.55)] overflow-hidden ${styles.credits}` : styles.rise} style={step(2)}>
				{rolls ? (
					<div className={styles.creditsRoll} style={{ "--duration": `${Math.max(24, card.names.length * 0.35)}s` } as CSSProperties}>
						{names(false)}
						{names(true)}
					</div>
				) : (
					names(false)
				)}
			</div>
		</Frame>
	);
}

export default function RecapSlide({ card, recap, playback, quiz }: { quiz: Quiz; card: RecapCard; recap: ClippedRecap; playback: ClipPlayback }) {
	switch (card.id) {
		case "opener":
			return <Opener card={card} recap={recap} playback={playback} />;
		case "year":
			return <Year card={card} recap={recap} />;
		case "first-year":
			return <FirstYear card={card} recap={recap} playback={playback} />;
		case "growth":
			return <Growth card={card} recap={recap} />;
		case "warm-up":
			return <WarmUp card={card} />;
		case "highlights":
			return <Highlights card={card} recap={recap} />;
		case "quiet-half-hour":
			return <QuietHalfHour card={card} />;
		case "rush-hour":
			return <RushHour card={card} />;
		case "best-night":
			return <BestNight card={card} />;
		case "category-gap":
			return <CategoryGap card={card} />;
		case "moment":
			return <Moment card={card} recap={recap} playback={playback} />;
		case "noob-counter":
			return <NoobCounter card={card} />;
		case "concentration":
			return <Concentration card={card} />;
		case "core-crew":
			return <CoreCrew card={card} recap={recap} />;
		case "roles":
			return <Awards card={card} recap={recap} quiz={quiz} />;
		case "thanks":
			return <Thanks card={card} recap={recap} />;
	}
}
