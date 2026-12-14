"use client";
/* eslint-disable @next/next/no-img-element -- Twitch thumbnails are remote pictures. */
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@heroui/react";
import type { RecapClipRef } from "@lib/clipped/types";
import type { ClipPlayback } from "./clipStage";
import { useRecapFormat } from "./format";
import styles from "./clipped.module.css";

const ROWS = 5;
const PER_ROW = 9;

/** Pictures of the other clips, drifting by behind the card. Each row moves as one piece, so it stays cheap. */
export function ClipWall({ pictures }: { pictures: string[] }) {
	if (pictures.length < PER_ROW) return null;
	return (
		<div aria-hidden='true' className={`pointer-events-none absolute inset-0 overflow-hidden ${styles.wall}`}>
			<div className={styles.wallRows}>
				{Array.from({ length: ROWS }, (_, row) => (
					<div key={row} className={styles.wallRow}>
						{Array.from({ length: PER_ROW }, (_, column) => (
							<img key={column} src={pictures[(row * PER_ROW + column) % pictures.length]} alt='' decoding='async' className='aspect-video min-w-0 flex-1 rounded-xl bg-surface-secondary object-cover' />
						))}
					</div>
				))}
			</div>
		</div>
	);
}

/** Plays a card's clip once someone stays on it for a moment, so passing over the hand loads nothing. */
function CardVideo({ clip, playback }: { clip: RecapClipRef; playback: ClipPlayback }) {
	const [source, setSource] = useState<string | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const { resolve, muted } = playback;
	useEffect(() => {
		let current = true;
		const timer = setTimeout(() => {
			resolve(clip.id)
				.catch(() => null)
				.then((url) => {
					if (current) setSource(url);
				});
		}, 200);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [clip.id, resolve]);
	return source ? <video src={source} autoPlay loop playsInline muted={muted} onPlaying={() => setIsPlaying(true)} onError={() => setSource(null)} aria-hidden='true' className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${isPlaying ? "" : "opacity-0"}`} /> : null;
}

/** The most watched clips as a hand of cards: the first in the middle, the next ones to its sides. A card opens to its full picture and plays. */
export function TopTen({ clips, playback }: { clips: RecapClipRef[]; playback: ClipPlayback }) {
	const format = useRecapFormat();
	const [open, setOpen] = useState<string | null>(null);
	return (
		<ol className={styles.hand} data-even={clips.length % 2 === 0 || undefined} aria-label='Your most watched clips'>
			{clips.map((clip, place) => {
				const offset = (place % 2 ? -1 : 1) * Math.ceil(place / 2);
				const isOpen = open === clip.id;
				const isWhole = isOpen || !place;
				return (
					<li key={clip.id} className={styles.handCard} data-open={isOpen || undefined} style={{ "--offset": offset, zIndex: isOpen ? clips.length + 1 : clips.length - place } as CSSProperties}>
						<Button
							variant='ghost'
							aria-expanded={isOpen}
							aria-label={`${clip.title}, ${format.number(clip.views)} ${clip.views === 1 ? "view" : "views"}`}
							onHoverStart={() => setOpen(clip.id)}
							onHoverEnd={() => setOpen((current) => (current === clip.id ? null : current))}
							onPress={({ pointerType }) => {
								if (pointerType !== "mouse") setOpen(isOpen ? null : clip.id);
							}}
							onBlur={() => setOpen((current) => (current === clip.id ? null : current))}
							// The usual shrink on press would pull the edge away from under a finger, and the press would not count.
							data-side={offset > 0 ? "right" : offset < 0 ? "left" : "middle"}
							className={`${styles.grip} block h-full min-w-0 transform-none! overflow-visible rounded-xl bg-transparent p-0 hover:bg-transparent md:rounded-2xl`}
						>
							<span className={`overflow-hidden rounded-xl bg-surface-secondary shadow-overlay ring-1 ring-white/15 md:rounded-2xl ${styles.face}`}>
								{clip.thumbnailUrl ? <img src={clip.thumbnailUrl} alt='' className='absolute inset-0 size-full object-cover' /> : null}
								{isOpen ? <CardVideo clip={clip} playback={playback} /> : null}
								<span className={`absolute inset-x-0 bottom-0 block bg-gradient-to-t from-black/90 to-transparent p-2 pt-10 text-xs font-semibold text-white md:p-3 md:pt-14 md:text-base ${isWhole ? "text-center" : offset > 0 ? "text-right" : "text-left"}`}>
									{isWhole ? <span className='block truncate'>{clip.title}</span> : null}
									<span className='block tabular-nums'>
										{format.number(clip.views)}
										{isWhole ? <span className='font-normal'> {clip.views === 1 ? "view" : "views"}</span> : null}
									</span>
								</span>
							</span>
						</Button>
					</li>
				);
			})}
		</ol>
	);
}
