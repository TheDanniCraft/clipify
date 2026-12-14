"use client";
/* eslint-disable @next/next/no-img-element -- Twitch thumbnails are remote poster frames. */
import { useEffect, useRef, useState } from "react";
import { Button, Link, Slider } from "@heroui/react";
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconVolume, IconVolumeOff } from "@tabler/icons-react";
import type { RecapClipRef } from "@lib/clipped/types";

export type ClipPlayback = { resolve: (clipId: string) => Promise<string | null>; muted: boolean; setMuted: (muted: boolean) => void };

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * A muted, looping clip with the same controls as the gallery player. `marks` puts points of
 * interest (0 to 1) on the seek bar and `onProgress` reports how far the clip has played.
 * Without playback it shows the thumbnail and a Twitch link, and reports the end right away.
 */
export default function ClipStage({ clip, playback, marks = [], onProgress }: { clip: RecapClipRef; playback: ClipPlayback; marks?: number[]; onProgress?: (progress: number) => void }) {
	const video = useRef<HTMLVideoElement>(null);
	const [source, setSource] = useState<string | null | undefined>();
	const [time, setTime] = useState(0);
	const [duration, setDuration] = useState(0);
	// Browsers may refuse to start a video on their own.
	const [paused, setPaused] = useState(true);
	const { resolve, muted, setMuted } = playback;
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

	const report = useRef(onProgress);
	useEffect(() => {
		report.current = onProgress;
	});
	useEffect(() => {
		if (source === null) report.current?.(1);
	}, [source]);
	// timeupdate only fires about four times a second, which makes the seek bar stutter.
	useEffect(() => {
		if (!source) return;
		let frame = requestAnimationFrame(function follow() {
			const element = video.current;
			if (element?.duration) {
				setTime(element.currentTime);
				report.current?.(element.currentTime / element.duration);
			}
			frame = requestAnimationFrame(follow);
		});
		return () => cancelAnimationFrame(frame);
	}, [source]);

	return (
		<figure className='relative aspect-video w-full overflow-hidden rounded-2xl bg-surface-secondary shadow-overlay'>
			{clip.thumbnailUrl ? <img src={clip.thumbnailUrl} alt='' className='absolute inset-0 size-full object-cover' /> : null}
			{source ? (
				<>
					<video ref={video} src={source} poster={clip.thumbnailUrl ?? undefined} autoPlay loop playsInline muted={muted} onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onDurationChange={(event) => setDuration(event.currentTarget.duration || 0)} onError={() => setSource(null)} aria-label={`Clip: ${clip.title}`} className='absolute inset-0 size-full object-cover' />
					<div className='dark absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/85 to-transparent px-3 pb-3 pt-12 text-white md:gap-3'>
						<Button isIconOnly variant='ghost' className='text-white' aria-label={paused ? "Play clip" : "Pause clip"} onPress={() => void (paused ? video.current?.play().catch(() => null) : video.current?.pause())}>
							{paused ? <IconPlayerPlayFilled className='size-5' /> : <IconPlayerPauseFilled className='size-5' />}
						</Button>
						<div className='relative min-w-0 flex-1'>
							<Slider
								aria-label='Clip position'
								minValue={0}
								maxValue={duration || 1}
								step={0.1}
								value={Math.min(time, duration || 1)}
								onChange={(value) => {
									if (typeof value === "number" && video.current) video.current.currentTime = value;
								}}
							>
								<Slider.Track>
									<Slider.Fill />
									<Slider.Thumb />
								</Slider.Track>
							</Slider>
							{marks.map((mark, index) => (
								<span key={index} aria-hidden='true' className='pointer-events-none absolute -top-2.5 h-2 w-0.5 rounded-full bg-white' style={{ left: `${mark * 100}%` }} />
							))}
						</div>
						<span className='text-sm tabular-nums'>
							{clock(time)} / {clock(duration)}
						</span>
						<Button isIconOnly variant='ghost' className='text-white' aria-label={muted ? "Turn sound on" : "Turn sound off"} onPress={() => setMuted(!muted)}>
							{muted ? <IconVolumeOff className='size-5' /> : <IconVolume className='size-5' />}
						</Button>
					</div>
				</>
			) : null}
			{source === null && clip.url ? (
				<Link href={clip.url} target='_blank' rel='noreferrer' className='absolute right-3 top-3 rounded-full bg-overlay px-4 py-2 text-sm'>
					Watch on Twitch
				</Link>
			) : null}
		</figure>
	);
}
