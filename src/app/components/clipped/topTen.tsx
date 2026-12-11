/* eslint-disable @next/next/no-img-element -- Twitch thumbnails are remote pictures. */
import type { CSSProperties } from "react";
import type { RecapClipRef } from "@lib/clipped/types";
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

/** The most watched clips as a hand of cards: the first in the middle, the next ones to its sides. */
export function TopTen({ clips }: { clips: RecapClipRef[] }) {
	const format = useRecapFormat();
	return (
		<ol className={styles.hand} data-even={clips.length % 2 === 0 || undefined} aria-label='Your most watched clips'>
			{clips.map((clip, place) => {
				const side = place % 2 ? -1 : 1;
				const offset = side * Math.ceil(place / 2);
				return (
					<li key={clip.id} className={styles.handCard} style={{ "--offset": offset, zIndex: clips.length - place } as CSSProperties}>
						<div className='relative aspect-[4/5] overflow-hidden rounded-xl bg-surface-secondary shadow-overlay ring-1 ring-white/15 md:rounded-2xl'>
							{clip.thumbnailUrl ? <img src={clip.thumbnailUrl} alt='' className='absolute inset-0 size-full object-cover' /> : null}
							<div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-10 text-white md:p-3 md:pt-14 ${offset > 0 ? "text-right" : offset < 0 ? "text-left" : "text-center"}`}>
								<p className={place ? "sr-only" : "truncate text-xs font-semibold md:text-base"}>{clip.title}</p>
								<p className='text-xs font-semibold tabular-nums md:text-base'>
									{format.number(clip.views)}
									<span className={place ? "sr-only" : "font-normal"}> {clip.views === 1 ? "view" : "views"}</span>
								</p>
							</div>
						</div>
					</li>
				);
			})}
		</ol>
	);
}
