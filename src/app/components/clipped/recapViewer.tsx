"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button, Chip, Dropdown, Label, Link, Tooltip } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconLock, IconPlayerPauseFilled, IconPlayerPlayFilled, IconShare } from "@tabler/icons-react";
import Logo from "@components/logo";
import type { Answers, CardOf, ClippedRecap } from "@lib/clipped/types";
import RecapSlide from "./cards";
import { awardOf, awardSlide, chapters, slideTitle, voteFor, type SlideId } from "./format";
import { isGuessable } from "./awards";
import ConfirmModal from "../confirmModal";
import { useAnswers, useDraft, type AccountVotes } from "./useAnswers";
import ShareCard from "./shareCard";
import { awardDuration, cardDuration } from "./timing";
import type { RecapSharing } from "./recapLink";
import ShareDialog from "./shareDialog";
import type { ShareLayout } from "./shareImage";
import { useShareImages } from "./useShareImages";
import styles from "./clipped.module.css";

/** The height in pixels that the tallest card needs at full size, which is more when it has less width. */
const fullHeight = (width: number) => (width < 1100 ? 860 : 720);

/** Low windows show every card smaller by the same amount, so none of them has to scroll. Phones scroll instead. */
function useStage() {
	const stage = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ fit: 1, height: 720 });
	useLayoutEffect(() => {
		if (!stage.current) return;
		const observer = new ResizeObserver(([{ contentRect }]) => {
			const fit = contentRect.width < 768 ? 1 : Math.min(1, Math.max(0.5, contentRect.height / fullHeight(contentRect.width)));
			setSize({ fit, height: contentRect.height / fit });
		});
		observer.observe(stage.current);
		return () => observer.disconnect();
	}, []);
	return { stage, style: { zoom: size.fit, "--fit": size.fit, "--stage": `${size.height}px` } as CSSProperties };
}

/** Every year that can be opened from here, newest first. */
export type RecapYears = { year: number; href: string }[];

export default function RecapViewer({ recap, resolveClip, sharing, account, home, years }: { recap: ClippedRecap; resolveClip: (clipId: string) => Promise<string | null>; sharing?: RecapSharing; account?: AccountVotes; home: string; years: RecapYears }) {
	// Visitors of a public recap watch it; only its creator gets the picture.
	const canShare = Boolean(sharing);
	const [answers, lockIn] = useAnswers(recap, account);
	const awards = useMemo(() => recap.cards.find((item): item is CardOf<"roles"> => item.id === "roles"), [recap]);
	const isOpen = Boolean(awards && !answers && isGuessable(awards));
	const track = useMemo(() => {
		const available = new Set<SlideId>(recap.cards.map((card) => card.id));
		if (canShare) available.add("share");
		// The vote, a page per award and all winners together. They stand in the timeline from the start, so it never changes its length.
		const pages = (slide: SlideId): SlideId[] => (slide === "roles" && awards ? [...(isGuessable(awards) ? [slide] : []), ...awards.roles.map((role) => awardSlide(role.key)), "winners"] : [slide]);
		return chapters.map((chapter) => ({ ...chapter, slides: chapter.slides.filter((slide) => available.has(slide)).flatMap(pages) })).filter((chapter) => chapter.slides.length);
	}, [recap, canShare, awards]);
	const slides = useMemo(() => track.flatMap((chapter) => chapter.slides), [track]);
	/** Award pages stay closed until the votes are in. Every way to them leads to the vote. */
	const isLocked = useCallback((slide: SlideId) => isOpen && (slide === "winners" || awardOf(slide) !== null), [isOpen]);
	const fromHash = useCallback(() => {
		const wanted = window.location.hash.slice(1) as SlideId;
		return Math.max(0, slides.indexOf(isLocked(wanted) ? "roles" : wanted));
	}, [slides, isLocked]);
	const [position, setPosition] = useState(() => ({ index: fromHash(), back: false }));
	const [playing, setPlaying] = useState(false);
	const [muted, setMuted] = useState(true);
	const [layout, setLayout] = useState<ShareLayout>("dashboard");
	const [isSharing, setIsSharing] = useState(false);
	const images = useShareImages(recap, canShare);
	const { index, back } = position;
	const slide = slides[index];
	const last = index === slides.length - 1;
	const running = playing && !last;
	const award = awards?.roles.find((role) => role.key === awardOf(slide));
	const card = award || slide === "winners" ? awards : recap.cards.find((item) => item.id === slide);
	const duration = award ? awardDuration(award.ranking.length) : card ? cardDuration(card) : 0;
	// Votes wait here until they are locked in, so a look at an earlier card or a reload does not lose them.
	const [draft, setVotes] = useDraft(`clipped-draft:${recap.creator.id}:${recap.year}`);
	// New clips can change who is nominated between two visits.
	const votes = useMemo(() => Object.fromEntries(Object.entries(draft).filter(([key, vote]) => awards?.roles.some((role) => role.key === key && role.options.some((names) => voteFor(names) === vote)))) as Answers, [draft, awards]);
	const [isConfirming, setIsConfirming] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [saveFailed, setSaveFailed] = useState(false);
	// Autoplay waits for the answers. Then the results get their full time.
	const isAsking = isOpen && slide === "roles";

	const voteCount = Object.keys(votes).length;

	const show = useCallback(
		(next: number) => {
			setPosition((current) => (current.index === next ? current : { index: next, back: next < current.index }));
			window.history.replaceState(window.history.state, "", `#${slides[next]}`);
		},
		[slides],
	);
	const go = useCallback(
		(next: number) => {
			if (next >= 0 && next < slides.length) show(isLocked(slides[next]) ? slides.indexOf("roles") : next);
		},
		[slides, isLocked, show],
	);

	// The later cards name the winners, so going on ends the vote. That needs a yes first.
	const move = useCallback((next: number) => (isAsking && next > index ? setIsConfirming(true) : go(next)), [isAsking, index, go, setIsConfirming]);

	// Clip links are resolved once and early, so videos do not pop in after their card.
	const links = useRef(new Map<string, Promise<string | null>>());
	const resolve = useCallback(
		(clipId: string) => {
			const known = links.current.get(clipId);
			if (known) return known;
			const request = resolveClip(clipId);
			links.current.set(clipId, request);
			request.catch(() => links.current.delete(clipId));
			return request;
		},
		[resolveClip],
	);
	useEffect(() => {
		for (const card of recap.cards) if (card.id === "opener" || card.id === "moment") void resolve(card.clip.id).catch(() => null);
	}, [recap, resolve]);

	useEffect(() => {
		const follow = () => setPosition((current) => ({ index: fromHash(), back: fromHash() < current.index }));
		window.addEventListener("hashchange", follow);
		return () => window.removeEventListener("hashchange", follow);
	}, [fromHash]);

	useEffect(() => {
		if (!running || isAsking) return;
		const timer = setTimeout(() => go(index + 1), duration);
		return () => clearTimeout(timer);
	}, [running, isAsking, index, duration, go]);

	useEffect(() => {
		const handle = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
			const target = event.target instanceof Element ? event.target : null;
			if (target?.closest("input, textarea, select, [role=radiogroup], [role=menu], [role=dialog]")) return;
			const key = event.key.toLowerCase();
			if (key === "arrowright" || key === "d") move(index + 1);
			else if (key === "arrowleft" || key === "a") go(index - 1);
			else if (event.key === "Home") go(0);
			else if (event.key === "End") move(slides.length - 1);
			else if (event.key === " " && !target?.closest("button, a")) setPlaying((value) => !value);
			else return;
			event.preventDefault();
		};
		window.addEventListener("keydown", handle);
		return () => window.removeEventListener("keydown", handle);
	}, [go, move, index, slides.length]);

	const { stage, style } = useStage();
	const touch = useRef<{ x: number; y: number; time: number } | null>(null);

	return (
		<main className={`fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] bg-background text-foreground ${styles.viewer}`}>
			<header className='flex items-center justify-between gap-3 px-4 pt-4 md:px-8 md:pt-6'>
				<h1 className='flex min-w-0 items-center gap-2 font-semibold'>
					<Link href={home} className='min-w-0 gap-2 font-semibold text-foreground no-underline'>
						<Logo size={24} aria-hidden='true' />
						<span className='truncate'>
							{sharing ? null : `${recap.creator.name}, `}Clipped <span className={years.length > 1 ? "max-sm:sr-only" : undefined}>{recap.year}</span>
						</span>
					</Link>
					{sharing ? (
						<Chip size='sm' variant='soft' color={sharing.isPublic ? "accent" : "default"} className='max-sm:hidden'>
							{sharing.isPublic ? "Public" : "Private"}
						</Chip>
					) : null}
				</h1>
				<div className='flex items-center gap-2'>
					{years.length > 1 ? (
						<Dropdown>
							<Button variant='secondary' aria-label={`Clipped ${recap.year}, choose another year`}>
								{recap.year}
								<IconChevronDown className='size-4' />
							</Button>
							<Dropdown.Popover placement='bottom end'>
								<Dropdown.Menu aria-label='Recap years' selectionMode='single' selectedKeys={new Set([String(recap.year)])}>
									{years.map(({ year, href }) => (
										<Dropdown.Item key={year} id={String(year)} href={href} textValue={`Clipped ${year}`}>
											<Dropdown.ItemIndicator />
											<Label>Clipped {year}</Label>
										</Dropdown.Item>
									))}
								</Dropdown.Menu>
							</Dropdown.Popover>
						</Dropdown>
					) : null}
					{sharing && slide !== "share" ? (
						<Button
							variant='secondary'
							isDisabled={!images}
							onPress={() => {
								setPlaying(false);
								setIsSharing(true);
							}}
						>
							<IconShare className='size-4' />
							<span className='max-sm:sr-only'>Share</span>
						</Button>
					) : null}
					<Button variant='secondary' isDisabled={last} onPress={() => setPlaying(!playing)}>
						{running ? <IconPlayerPauseFilled className='size-4' /> : <IconPlayerPlayFilled className='size-4' />}
						<span className='max-sm:sr-only'>{running ? "Pause" : "Play"}</span>
					</Button>
					{sharing ? null : (
						<Link href='/recap' className={buttonVariants()}>
							Get your own
						</Link>
					)}
				</div>
			</header>

			<div
				ref={stage}
				className='relative min-h-0 overflow-clip'
				onTouchStart={(event) => {
					// Menus and dialogs render elsewhere, but their touches arrive here too.
					const isOwn = event.touches.length === 1 && event.currentTarget.contains(event.target as Node);
					touch.current = isOwn ? { x: event.touches[0].clientX, y: event.touches[0].clientY, time: event.timeStamp } : null;
				}}
				onTouchEnd={(event) => {
					const from = touch.current;
					touch.current = null;
					if (!from) return;
					const { clientX, clientY } = event.changedTouches[0];
					const x = clientX - from.x;
					const y = clientY - from.y;
					if (Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.5) return move(index + (x < 0 ? 1 : -1));
					// A tap works like in a story: the left third goes back, the rest goes on.
					const isTap = Math.hypot(x, y) < 10 && event.timeStamp - from.time < 350;
					if (!isTap || isAsking || (event.target as Element).closest("a, button, input, label, video, [role=slider]")) return;
					// Without this the tap would also press whatever the next card shows there.
					event.preventDefault();
					const { left, width } = event.currentTarget.getBoundingClientRect();
					move(index + (clientX - left < width / 3 ? -1 : 1));
				}}
			>
				<section key={slide} aria-label={slideTitle(slide)} style={style} className={`absolute inset-0 flex overflow-y-auto overflow-x-hidden has-[[data-flying]]:overflow-hidden px-4 py-6 md:px-16 md:py-8 ${back ? styles.sweepBack : styles.sweep}`}>
					{card ? <RecapSlide card={card} recap={recap} playback={{ resolve, muted, setMuted }} quiz={{ answers, votes, setVotes, finish: () => setIsConfirming(true), award, isResult: slide === "winners", open: (key) => go(slides.indexOf(key ? awardSlide(key) : "winners")) }} /> : sharing ? <ShareCard recap={recap} images={images} layout={layout} setLayout={setLayout} onShare={() => setIsSharing(true)} sharing={sharing} /> : null}
				</section>
				<span key={`playhead-${slide}`} aria-hidden='true' className={`${styles.playhead} ${back ? styles.playheadBack : ""}`} />
				<p aria-live='polite' className='sr-only'>
					{slideTitle(slide)}, {index + 1} of {slides.length}
				</p>
			</div>

			<nav aria-label='Recap timeline' className='flex items-end gap-2 px-4 pb-4 pt-2 md:gap-4 md:px-8 md:pb-6'>
				<Button isIconOnly variant='tertiary' aria-label='Previous card' isDisabled={index === 0} onPress={() => go(index - 1)}>
					<IconChevronLeft className='size-5' />
				</Button>
				<div className='flex min-w-0 flex-1 gap-2 md:gap-3'>
					{track.map((chapter) => (
						<div key={chapter.title} className='min-w-0' style={{ flex: `${chapter.slides.length} 0 0` }}>
							<p className={`hidden truncate text-sm md:block ${chapter.slides.includes(slide) ? "text-foreground" : "text-muted"}`}>{chapter.title}</p>
							<div className='flex gap-0.5 md:gap-1'>
								{chapter.slides.map((item) => {
									const at = slides.indexOf(item);
									const current = at === index;
									const locked = isLocked(item);
									return (
										<Tooltip key={item} delay={200}>
											<Button variant='ghost' isDisabled={locked} aria-label={locked ? `${slideTitle(item)}, opens after your vote` : slideTitle(item)} aria-current={current ? "step" : undefined} onPress={() => move(at)} className='h-9 min-w-0 flex-1 rounded-md bg-transparent px-0 hover:bg-transparent'>
												<span className={`relative block h-2.5 w-full overflow-hidden rounded-sm md:h-3 ${!locked && (at < index || (current && !running)) ? "bg-accent" : "bg-[var(--bar)]"} ${current ? "ring-2 ring-foreground" : ""}`}>
													{current && running && !isAsking ? <span className={`absolute inset-0 bg-accent ${styles.progress}`} style={{ "--duration": `${duration}ms` } as CSSProperties} /> : locked ? <IconLock className='absolute inset-0 m-auto size-2.5 max-md:hidden' aria-hidden='true' /> : null}
												</span>
											</Button>
											<Tooltip.Content>{slideTitle(item)}</Tooltip.Content>
										</Tooltip>
									);
								})}
							</div>
						</div>
					))}
				</div>
				<Button isIconOnly aria-label='Next card' isDisabled={last} onPress={() => move(index + 1)}>
					<IconChevronRight className='size-5' />
				</Button>
			</nav>
			<ConfirmModal
				isOpen={isConfirming}
				isPending={isSaving}
				onOpenChange={(open) => {
					setSaveFailed(false);
					setIsConfirming(open);
				}}
				title={voteCount ? "Lock in your votes?" : "Skip voting?"}
				description={
					<>
						{voteCount ? `You voted on ${voteCount} of ${awards?.roles.length} awards. You can't change or add votes after this.` : "You will see the winners right away and can't vote on them anymore."}
						{saveFailed ? (
							<p role='alert' className='mt-3 text-sm text-danger'>
								That didn&apos;t save. Try again or reload the page, your votes will still be here.
							</p>
						) : null}
					</>
				}
				confirmLabel={voteCount ? "Lock in" : "Skip voting"}
				cancelLabel='Keep voting'
				confirmVariant='primary'
				onConfirm={async () => {
					setIsSaving(true);
					setSaveFailed(false);
					const isSaved = await lockIn(votes);
					setIsSaving(false);
					if (!isSaved) return setSaveFailed(true);
					setVotes({});
					setIsConfirming(false);
					show(slides.indexOf("roles") + 1);
				}}
			/>
			{sharing ? <ShareDialog recap={recap} images={images} layout={layout} sharing={sharing} isOpen={isSharing} onOpenChange={setIsSharing} /> : null}
		</main>
	);
}
