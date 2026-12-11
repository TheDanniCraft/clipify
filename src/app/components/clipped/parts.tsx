"use client";
import { type CSSProperties, type ReactNode } from "react";
import { Avatar } from "@heroui/react";
import { IconScissors } from "@tabler/icons-react";
import { pictureUrl } from "./format";
import styles from "./clipped.module.css";

export const step = (index: number) => ({ "--i": index }) as CSSProperties;
export const Strong = ({ children }: { children: ReactNode }) => <span className='text-accent-soft-foreground'>{children}</span>;

/** An answer the animation is still counting up to. Screen readers get it right away. */
export function Reveal({ isReady, count, children }: { isReady: boolean; count: string; children: ReactNode }) {
	return (
		<Strong>
			{isReady ? (
				<span className={`inline-block ${styles.pop}`}>{children}</span>
			) : (
				<>
					<span aria-hidden='true' className='tabular-nums'>
						{count}
					</span>
					<span className='sr-only'>{children}</span>
				</>
			)}
		</Strong>
	);
}
export const Later = ({ isReady, children }: { isReady: boolean; children: ReactNode }) => <span className={`transition-opacity duration-500 ${isReady ? "" : "opacity-0"}`}>{children}</span>;

export function Frame({ title, lead, aside, children }: { title: ReactNode; lead?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
	return (
		<div className={`m-auto flex w-full flex-col gap-8 md:gap-12 ${styles.page}`}>
			<div className={aside ? "grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12" : undefined}>
				<div className='max-w-4xl space-y-4'>
					<h2 className={`text-balance text-4xl font-bold leading-[1.05] tracking-tight md:text-6xl ${styles.rise}`}>{title}</h2>
					{lead ? (
						<p className={`max-w-2xl text-pretty text-lg text-muted md:text-xl ${styles.rise}`} style={step(1)}>
							{lead}
						</p>
					) : null}
				</div>
				{aside}
			</div>
			{children}
		</div>
	);
}

/**
 * Clips passing by, like a kill feed: each new row grows in at the bottom and pushes the
 * others up until they leave past the top edge. Decoration, so it stays behind the card.
 */
export function ClipFeed({ clips, landing = 420, className = "" }: { landing?: number; clips: { id: string; title: ReactNode; detail: ReactNode }[]; className?: string }) {
	return (
		<ul aria-hidden='true' className={`pointer-events-none flex flex-col justify-end overflow-hidden ${className}`} style={{ "--landing": `${landing}ms` } as CSSProperties}>
			{/* Older ones have already left past the top edge. */}
			{clips.slice(-12).map((clip) => (
				<li key={clip.id} className='shrink-0'>
					<ClipToast title={clip.title} detail={clip.detail} />
				</li>
			))}
		</ul>
	);
}

/** One clip in a feed. */
export function ClipToast({ title, detail, person }: { title: ReactNode; detail: ReactNode; person?: ReactNode }) {
	return (
		<div className={styles.toast}>
			<div className='min-h-0 overflow-hidden'>
				<div className='mb-2 flex items-center gap-3 rounded-xl bg-surface px-4 py-3'>
					{person ?? (
						<span className={`flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground`}>
							<IconScissors className='size-5' aria-hidden='true' />
						</span>
					)}
					<div className='min-w-0'>
						<p className='truncate text-lg font-semibold leading-snug'>{title}</p>
						<p className='truncate text-sm text-muted tabular-nums'>{detail}</p>
					</div>
				</div>
			</div>
		</div>
	);
}

/** Someone's Twitch picture, or their initials. The name always stands next to it. */
export function Person({ name, avatars, className = "size-10", large = false }: { name: string; avatars: Record<string, string>; className?: string; large?: boolean }) {
	return (
		<Avatar className={`shrink-0 rounded-full ${className}`} aria-hidden='true'>
			<Avatar.Image src={pictureUrl(avatars[name], large ? 150 : 70)} alt='' />
			<Avatar.Fallback>{name.slice(0, 2).toUpperCase()}</Avatar.Fallback>
		</Avatar>
	);
}
