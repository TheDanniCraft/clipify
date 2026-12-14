"use client";
/* eslint-disable @next/next/no-img-element -- Twitch thumbnails are remote pictures. */
import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react";
import { IconVolume, IconVolumeOff } from "@tabler/icons-react";
import LocalizedDate from "@components/localizedDate";
import { usePlayback } from "@/app/hooks/usePlayback";
import type { CardOf, RecapClipRef } from "@lib/clipped/types";
import type { ClipPlayback } from "./clipStage";
import { useRecapFormat } from "./format";
import { Strong, step } from "./parts";
import { nightTiming } from "./timing";
import styles from "./clipped.module.css";

/** One clip of the montage. It loads ahead of its turn, and its picture stands in until it plays. */
function Shot({ clip, isOn, isWhole, playback }: { clip: RecapClipRef; isOn: boolean; isWhole: boolean; playback: ClipPlayback }) {
	const video = useRef<HTMLVideoElement>(null);
	const [source, setSource] = useState<string | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const { resolve, muted } = playback;
	useEffect(() => {
		let current = true;
		resolve(clip.id)
			.catch(() => null)
			.then((url) => {
				if (current) setSource(url);
			});
		return () => {
			current = false;
		};
	}, [clip.id, resolve]);
	useEffect(() => {
		if (isOn) void video.current?.play().catch(() => null);
		else video.current?.pause();
	}, [isOn, source]);
	return (
		<div aria-hidden='true' className={`absolute inset-0 overflow-hidden ${isOn ? styles.cut : "invisible"}`}>
			{clip.thumbnailUrl ? <img src={clip.thumbnailUrl} alt='' className={`absolute inset-0 size-full object-cover ${isOn ? styles.push : ""}`} /> : null}
			{source ? (
				<video
					ref={video}
					src={source}
					preload='auto'
					loop
					playsInline
					muted={muted || !isOn}
					// Clips build up to their moment, so a short look starts late.
					onLoadedMetadata={(event) => {
						if (!isWhole) event.currentTarget.currentTime = event.currentTarget.duration * 0.55;
					}}
					onPlaying={() => setIsPlaying(true)}
					onError={() => setSource(null)}
					className={`absolute inset-0 size-full object-cover ${isPlaying ? "" : "opacity-0"}`}
				/>
			) : null}
		</div>
	);
}

/** Runs to the time of the next clip instead of jumping there. */
function Clock({ minute }: { minute: number }) {
	const format = useRecapFormat();
	const [shown, setShown] = useState(minute);
	const from = useRef(minute);
	useEffect(() => {
		const start = from.current;
		let frame = requestAnimationFrame(function run(now: number, began = now) {
			const share = Math.min(1, (now - began) / nightTiming.roll);
			from.current = start + (minute - start) * (1 - (1 - share) ** 3);
			setShown(Math.round(from.current));
			if (share < 1) frame = requestAnimationFrame((next) => run(next, began));
		});
		return () => cancelAnimationFrame(frame);
	}, [minute]);
	return <>{format.clock(shown)}</>;
}

/** The biggest night once more, in fast forward: its clips cut from one to the next while the clock runs. The most watched one stays on twice as long. */
export function Night({ card, playback }: { card: CardOf<"highlights">; playback: ClipPlayback }) {
	const format = useRecapFormat();
	const { night } = card;
	const main = night.reduce((found, clip) => (clip.views > found.views ? clip : found));
	const perClip = nightTiming.perClip(night.length);
	const played = usePlayback(night.length + 1, perClip, nightTiming.start);
	const isOver = played > night.length;
	const turn = night.indexOf(main);
	const [picked, setPicked] = useState<string | null>(null);
	const at = picked ? night.findIndex((clip) => clip.id === picked) : Math.min(night.length - 1, played > turn ? played - 1 : played);
	const clip = night[at];
	const ahead = isOver || picked ? [] : night.slice(at + 1, at + 3);
	const shots = [...new Map([clip, ...ahead].map((item) => [item.id, item])).values()];
	const elapsed = (Date.parse(clip.createdAt) - Date.parse(night[0].createdAt)) / 60_000;
	return (
		<>
			<div className={`absolute inset-0 ${styles.night}`}>
				{shots.map((item) => (
					<Shot key={`${item.id}-${picked ? "full" : "short"}`} clip={item} isOn={item === clip} isWhole={Boolean(picked)} playback={playback} />
				))}
			</div>
			<div className={`relative z-10 m-auto flex min-h-full w-full flex-col justify-between gap-6 ${styles.page}`}>
				<div className='space-y-3'>
					<h2 className={`text-balance text-4xl font-bold leading-[1.05] tracking-tight md:text-6xl ${styles.rise}`}>
						Your biggest night was{" "}
						<Strong>
							<LocalizedDate value={card.day} timeZone='UTC' />
						</Strong>
					</h2>
					<p className={`text-lg md:text-xl ${styles.rise}`} style={step(1)}>
						{format.number(card.clips)} clips in one stream. Here it is again.
					</p>
				</div>
				<div className='space-y-4 md:space-y-5'>
					<div className='flex items-end justify-between gap-4'>
						<div className='min-w-0'>
							<p className='text-5xl font-bold leading-none tracking-tight tabular-nums md:text-8xl'>
								<Clock minute={night[0].minute + elapsed} />
							</p>
							<div key={clip.id} className={`mt-3 ${styles.pop}`}>
								<p className='truncate text-lg font-semibold md:text-2xl'>{clip.title}</p>
								<p className='truncate text-sm md:text-base'>
									{clip === main ? "Most watched that night, " : ""}clipped by {clip.clipperName}
								</p>
							</div>
						</div>
						<div className='flex shrink-0 items-center gap-2'>
							<p className='text-lg font-semibold tabular-nums md:text-2xl'>
								{format.number(clip.nth)} of {format.number(card.clips)}
							</p>
							<Button isIconOnly variant='tertiary' aria-label={playback.muted ? "Turn sound on" : "Turn sound off"} onPress={() => playback.setMuted(!playback.muted)}>
								{playback.muted ? <IconVolumeOff className='size-5' /> : <IconVolume className='size-5' />}
							</Button>
						</div>
					</div>
					<ol className='grid auto-cols-fr grid-flow-col gap-1 md:gap-2' aria-label='Clips of that night'>
						{night.map((item, index) => (
							<li key={item.id} className='min-w-0'>
								<Button variant='ghost' aria-label={`Play ${item.title}`} aria-pressed={item === clip} onPress={() => setPicked(item.id)} className={`relative block h-9 w-full min-w-0 overflow-hidden rounded-md bg-surface-secondary p-0 transition-opacity md:aspect-video md:h-auto md:rounded-lg ${item === clip ? "ring-2 ring-accent" : index > at && !isOver && !picked ? "opacity-30" : "opacity-80"}`}>
									{item.thumbnailUrl ? <img src={item.thumbnailUrl} alt='' className='absolute inset-0 size-full object-cover' /> : null}
								</Button>
							</li>
						))}
					</ol>
				</div>
			</div>
		</>
	);
}
