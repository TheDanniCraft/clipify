"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconBrandTwitch, IconGiftFilled } from "@tabler/icons-react";
import { openGiftAction, startCardGift } from "@actions/gifts";
import LocalizedDate from "@components/localizedDate";
import { giftLength, type GiftPeriod, type OpenGiftProblem } from "@lib/gifts";
import { CLASSIC_THEME, type GiftTheme } from "@lib/giftThemes";
import CopyGiftLink from "./copyGiftLink";
import { PackedMessage } from "./giftMessage";
import GiftBox, { PACKING, PACKED_TIME, TAPS_TO_OPEN, type PackStep } from "./giftBox";
import GiftScene, { groundButtonStyle, groundStyle, skyStyle } from "./giftScene";

const HINTS = ["Tap the present to unwrap it", "There's something inside!", "The bow is coming off", "Now the ribbon", "One more tap!", "Opening your present"];

const PROBLEMS: Record<OpenGiftProblem, string> = {
	SIGNED_OUT: "You were signed out. Reload the page and sign in to open it.",
	NOT_FOUND: "This gift doesn't exist anymore.",
	OWN_GIFT: "This one is yours to give. Send the link to a friend.",
	NOT_PAID: "This gift isn't paid yet. Try again in a moment.",
	ENDED: "This gift link has ended.",
	ALREADY_OPENED: "Someone else was faster and already opened this gift.",
	ALREADY_PRO: "You already have Pro, so there is nothing to add. Pass the link on to someone who doesn't.",
	ONE_PER_PERSON: "You already opened one of these. Pass this one on to someone else.",
	NOT_ALLOWED: "Only the channel owner can open a gift. Sign in with your own Twitch account.",
	FAILED: "That didn't work. The gift is still wrapped, so try again in a moment.",
};

const noteClass = (note: string) => `whitespace-pre-line text-pretty wrap-anywhere font-bold tracking-tight ${note.length > 80 ? "text-xl sm:text-2xl" : "text-2xl sm:text-4xl"}`;

const titleClass = "text-balance text-3xl font-bold tracking-tight sm:text-5xl";
const fromClass = "text-lg font-medium";
const textClass = "mx-auto max-w-lg text-pretty text-white/90 sm:text-lg";

/** Invisible words that keep the room for everything this page can say, so the landscape never moves when the words change. They are drawn by CSS, so nobody finds or hears them. */
function Reserve({ title, from, text, note = "" }: { title: string; from?: string; text: string; note?: string }) {
	const words = "before:content-[attr(data-words)]";
	return (
		<div aria-hidden='true' className='invisible col-start-1 row-start-1 flex flex-col gap-3'>
			<p data-words={note || title} className={`${words} ${note ? noteClass(note) : titleClass}`} />
			{from ? <p data-words={from} className={`${words} ${fromClass}`} /> : null}
			<p data-words={text} className={`${words} ${textClass}`} />
		</div>
	);
}

export type GiftView = "signed-out" | "own" | "ready" | "taken" | "ended";
/** What the visitor got. Without a period, the time is saved or runs through their subscription. */
export type GiftResult = { isSaved: boolean; period: GiftPeriod | null };
type OpenGiftProps = { code: string; url: string; sender: string; months: number; theme?: GiftTheme; view: GiftView; message?: string; startsInPreview?: boolean; /** The buyer just paid and packs the gift now. */ startsPacking?: boolean; result?: GiftResult | null; /** The monthly price after the free time, when the gift needs a card. */ renewsAt?: string | null };

export default function OpenGift({ code, url, sender, months, theme = CLASSIC_THEME, view: actualView, message = "", startsInPreview = false, startsPacking = false, result: initialResult = null, renewsAt = null }: OpenGiftProps) {
	const [result, setResult] = useState(initialResult);
	const [problem, setProblem] = useState<OpenGiftProblem | null>(null);
	const [pending, setPending] = useState(false);
	const [taps, setTaps] = useState(0);
	const [isPreview, setIsPreview] = useState(startsInPreview && actualView === "own");
	const [packStep, setPackStep] = useState<PackStep | null>(startsPacking ? "card" : null);
	const view = isPreview ? "ready" : actualView;
	const packing = view === "own" && packStep ? PACKING[packStep] : undefined;
	const heading = useRef<HTMLHeadingElement>(null);
	const length = giftLength(months);
	const { words, colors } = theme;

	// The button that opened the gift is gone, so the keyboard and screen readers continue at the result.
	useEffect(() => {
		if (result && !initialResult) heading.current?.focus({ preventScroll: true });
	}, [result, initialResult]);

	// The link appears when the ribbon is tied. Reloading the page later doesn't start again.
	useEffect(() => {
		if (packStep !== "done") return;
		const timer = setTimeout(() => {
			setPackStep(null);
			window.history.replaceState(window.history.state, "", window.location.pathname);
		}, PACKED_TIME);
		return () => clearTimeout(timer);
	}, [packStep]);
	const placePiece = () => packing && setPackStep(packing.next);

	async function open() {
		if (isPreview) {
			const endsAt = new Date();
			endsAt.setMonth(endsAt.getMonth() + months);
			return setResult({ isSaved: false, period: { startsAt: new Date().toISOString(), endsAt: endsAt.toISOString() } });
		}
		setPending(true);
		setProblem(null);
		try {
			if (renewsAt) {
				const checkout = await startCardGift(code);
				if (checkout.ok) return window.location.assign(checkout.url);
				// Someone who got Pro in the meantime opens it without a card.
				if (checkout.code !== "ALREADY_PRO") {
					setProblem(checkout.code);
					return setPending(false);
				}
			}
			const opened = await openGiftAction(code);
			if (opened.ok) setResult({ isSaved: !opened.period, period: opened.period });
			else fail(opened.code);
		} catch {
			fail("FAILED");
		}
		setPending(false);
	}

	// The lid closes again, but one tap is enough for the next try.
	function fail(code: OpenGiftProblem) {
		setProblem(code);
		setTaps(TAPS_TO_OPEN - 1);
	}

	function tap() {
		if (pending) return;
		setTaps(Math.min(taps + 1, TAPS_TO_OPEN));
		if (taps + 1 >= TAPS_TO_OPEN) void open();
	}

	function openNow() {
		setTaps(TAPS_TO_OPEN);
		void open();
	}

	function showPreview(isShown: boolean) {
		setIsPreview(isShown);
		setResult(null);
		setTaps(0);
		window.scrollTo({ top: 0 });
	}

	const isUnwrapping = view === "ready" && !result && !renewsAt;
	// Once the gift is open, the sender's own words say it best.
	const note = result ? message : "";
	const greeting = !note && words.greeting ? `${words.greeting} ` : "";
	const ownTitle = "Your gift is ready to send";
	const ownText = `You can't open your own gift, so send this link to a friend. The first person to open it gets ${length} of Pro.`;
	const giftTitle = `${sender} sent you a ${words.present}`;
	const giftText = renewsAt ? `${length} of Clipify Pro for free, to show your best Twitch clips on stream. After that it's ${renewsAt} a month until you cancel. You need a card to start.` : `${length} of Clipify Pro, to show your best Twitch clips on stream. No card needed, and it ends by itself.`;
	const savedText = "You already have Pro, so your gift waits for you and will start when your plan ends.";
	const isOver = !result && (view === "taken" || view === "ended");
	const title = result ? (result.isSaved ? `${length} of Pro, saved for you` : `${length} of Pro is yours`) : view === "taken" ? "This gift is already open" : view === "ended" ? "This gift link has ended" : packing ? packing.title : view === "own" ? ownTitle : giftTitle;

	return (
		<main className='flex min-h-dvh flex-col text-center'>
			<section className='dark relative flex min-h-[calc(100svh-17rem)] shrink-0 flex-col items-center overflow-hidden px-6 pt-32 text-white sm:pt-28' style={skyStyle(theme)}>
				<GiftScene theme={theme} />
				<div className='relative z-10 grid w-full max-w-2xl'>
					<Reserve title={giftTitle} text={giftText} />
					<Reserve title={ownTitle} text={ownText} />
					<Reserve title={PACKING.ribbon!.title} text={PACKING.ribbon!.text} />
					<Reserve title={`${length} of Pro, saved for you`} note={message} from={`From ${sender}`} text={savedText} />
					<div className='col-start-1 row-start-1 flex flex-col gap-3 text-shadow-md'>
						<h1 ref={heading} tabIndex={-1} className={`outline-none ${note ? noteClass(note) : titleClass}`}>
							{note || title}
						</h1>
						{result ? <p className={fromClass}>From {sender}</p> : null}
						<p className={textClass}>
							{result?.period ? (
								<>
									{greeting}You have Pro until <LocalizedDate value={result.period.endsAt} />.
								</>
							) : result?.isSaved ? (
								savedText
							) : result ? (
								"You find everything about your plan in your billing settings."
							) : isOver ? (
								"Clipify itself is free to use, so have a look around."
							) : packing ? (
								packing.text
							) : view === "own" ? (
								ownText
							) : (
								giftText
							)}
						</p>
					</div>
				</div>
				<div className='relative mb-7 mt-auto pt-12 sm:mb-10'>
					<GiftBox key={isPreview ? "preview" : "gift"} theme={theme} isOpen={Boolean(result) || isOver} step={packing ? packStep! : "done"} onPlace={packing && packStep !== "done" ? placePiece : undefined} isTappable={isUnwrapping} months={months} taps={taps} isWaiting={pending && isUnwrapping} className='relative h-60 w-auto max-w-full sm:h-72' />
					{isUnwrapping ? <Button aria-label='Unwrap the present' variant='ghost' className='absolute inset-0 m-auto size-full touch-manipulation rounded-3xl bg-transparent ring-offset-0 hover:bg-transparent data-[focus-visible=true]:ring-white' onPress={tap} /> : null}
				</div>
			</section>
			<section className={`flex-1 px-6 pb-10 pt-2 text-foreground ${colors.isGroundLight ? "light" : "dark"}`} style={groundStyle(theme)}>
				<div className='flex flex-col items-center gap-5' style={groundButtonStyle(theme)}>
					{message && !result && renewsAt && view === "ready" ? (
						<figure className='flex w-full max-w-lg flex-col gap-2 rounded-2xl bg-surface p-5'>
							<blockquote className='whitespace-pre-line text-pretty wrap-anywhere text-lg'>{message}</blockquote>
							<figcaption className='text-sm text-muted'>{sender}</figcaption>
						</figure>
					) : null}
					{result || isUnwrapping ? (
						// The same height before and after, so opening the present doesn't move the landscape.
						<div className='flex h-22 flex-col items-center justify-center gap-5'>
							{result ? (
								<Link href='/dashboard' className={buttonVariants({ size: "lg" })}>
									Go to your dashboard
								</Link>
							) : (
								<>
									<p role='status' className='text-lg font-semibold'>
										{HINTS[taps]}
									</p>
									<Button variant='ghost' isPending={pending} onPress={openNow}>
										Just open it
									</Button>
								</>
							)}
						</div>
					) : isOver ? (
						<Link href='/' className={buttonVariants({ size: "lg" })}>
							Discover Clipify
						</Link>
					) : packing ? (
						<div className='flex h-22 items-center'>{packStep === "done" ? null : <Button onPress={placePiece}>Do it for me</Button>}</div>
					) : view === "own" ? (
						<div className='flex w-full max-w-lg flex-col items-center gap-5 rounded-3xl bg-surface p-5 shadow-lg sm:p-6'>
							<CopyGiftLink url={url} />
							<PackedMessage message={message} />
							<Button variant='ghost' onPress={() => showPreview(true)}>
								See what your friend will see
							</Button>
						</div>
					) : view === "signed-out" ? (
						<Link href={`/login?returnUrl=${encodeURIComponent(`/gift/${code}`)}`} className={buttonVariants({ size: "lg", className: "gap-2" })}>
							<IconBrandTwitch aria-hidden='true' className='size-5' />
							Sign in with Twitch to open it
						</Link>
					) : (
						<Button size='lg' isPending={pending} onPress={() => void open()}>
							<IconGiftFilled aria-hidden='true' className='size-5' />
							Continue to checkout
						</Button>
					)}
					{problem ? (
						<p role='alert' className='max-w-sm text-pretty rounded-2xl bg-surface px-4 py-3 text-sm text-danger'>
							{PROBLEMS[problem]}
						</p>
					) : null}
					{isPreview ? (
						<Alert status='accent' className='w-full max-w-lg text-left'>
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Title>This is what your friend sees</Alert.Title>
								<Alert.Description>Try it out, your gift stays wrapped.</Alert.Description>
							</Alert.Content>
							<Button size='sm' variant='secondary' className='shrink-0' onPress={() => showPreview(false)}>
								Back to your gift
							</Button>
						</Alert>
					) : null}
				</div>
			</section>
		</main>
	);
}
