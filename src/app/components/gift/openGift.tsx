"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconBrandTwitch, IconGiftFilled } from "@tabler/icons-react";
import { openGiftAction, startCardGift } from "@actions/gifts";
import LocalizedDate from "@components/localizedDate";
import { DEFAULT_GIFT_THEME, giftLength, type GiftPeriod, type OpenGiftProblem } from "@lib/gifts";
import { giftTheme, type GiftTheme } from "@lib/giftThemes";
import CopyGiftLink from "./copyGiftLink";
import GiftMessage from "./giftMessage";
import GiftBox, { TAPS_TO_OPEN } from "./giftBox";
import GiftScene, { groundButtonStyle, groundStyle, skyStyle } from "./giftScene";
import SceneMotion from "./sceneMotion";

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

export type GiftView = "signed-out" | "own" | "unpaid" | "ready" | "taken" | "ended";
/** What the visitor got. Without a period, the time is saved or runs through their subscription. */
export type GiftResult = { isSaved: boolean; period: GiftPeriod | null };
type OpenGiftProps = { code: string; url: string; sender: string; months: number; theme?: GiftTheme; view: GiftView; message?: string; startsInPreview?: boolean; result?: GiftResult | null; /** The monthly price after the free time, when the gift needs a card. */ renewsAt?: string | null };

export default function OpenGift({ code, url, sender, months, theme = DEFAULT_GIFT_THEME, view: actualView, message: initialMessage = "", startsInPreview = false, result: initialResult = null, renewsAt = null }: OpenGiftProps) {
	const router = useRouter();
	const [result, setResult] = useState(initialResult);
	const [problem, setProblem] = useState<OpenGiftProblem | null>(null);
	const [pending, setPending] = useState(false);
	const [taps, setTaps] = useState(0);
	const [message, setMessage] = useState(initialMessage);
	const [isPreview, setIsPreview] = useState(startsInPreview && actualView === "own");
	const view = isPreview ? "ready" : actualView;
	const heading = useRef<HTMLHeadingElement>(null);
	const length = giftLength(months);
	const { words, colors, effect } = giftTheme(theme);

	// The button that opened the gift is gone, so the keyboard and screen readers continue at the result.
	useEffect(() => {
		if (result && !initialResult) heading.current?.focus();
	}, [result, initialResult]);

	// Creem confirms a payment within seconds, usually after the buyer is already back here.
	useEffect(() => {
		if (view !== "unpaid") return;
		const timer = setInterval(() => router.refresh(), 3000);
		return () => clearInterval(timer);
	}, [view, router]);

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
	}

	const isUnwrapping = view === "ready" && !result && !renewsAt;
	// Once the gift is open, the sender's own words say it best.
	const note = result ? message : "";
	const greeting = !note && words.greeting ? `${words.greeting} ` : "";
	const isOver = !result && (view === "taken" || view === "ended");
	const title = result ? (result.isSaved ? `${length} of Pro, saved for you` : `${length} of Pro is yours`) : view === "taken" ? "This gift is already open" : view === "ended" ? "This gift link has ended" : view === "own" ? "Your gift is ready to send" : view === "unpaid" ? "Wrapping your gift" : `${sender} sent you a ${words.present}`;

	return (
		<main className='flex min-h-dvh flex-col text-center'>
			<section className='dark relative flex flex-1 flex-col items-center overflow-hidden px-6 pt-32 text-white sm:pt-28' style={skyStyle(theme)}>
				<GiftScene theme={theme} isPage />
				<div className='relative z-10 flex max-w-2xl flex-col gap-3 text-shadow-md'>
					<h1 ref={heading} tabIndex={-1} className={`font-bold tracking-tight outline-none ${note ? "whitespace-pre-line text-pretty wrap-anywhere" : "text-balance"} ${note.length > 80 ? "text-xl sm:text-2xl" : note ? "text-2xl sm:text-4xl" : "text-3xl sm:text-5xl"}`}>
						{note || title}
					</h1>
					{result ? <p className='text-lg font-medium'>From {sender}</p> : null}
					<p className='mx-auto max-w-lg text-pretty text-white/90 sm:text-lg'>
						{result?.period ? (
							<>
								{greeting}You have Pro until <LocalizedDate value={result.period.endsAt} />.
							</>
						) : result?.isSaved ? (
							"You already have Pro, so your gift waits for you and will start when your plan ends."
						) : result ? (
							"You find everything about your plan in your billing settings."
						) : isOver ? (
							"Clipify itself is free to use, so have a look around."
						) : view === "own" ? (
							`You can't open your own gift, so send this link to a friend. The first person to open it gets ${length} of Pro.`
						) : view === "unpaid" ? (
							"We're waiting for your payment to be confirmed. Your link appears here in a moment, and you also find it under Gift Pro in your dashboard."
						) : renewsAt ? (
							`${length} of Clipify Pro for free, to show your best Twitch clips on stream. After that it's ${renewsAt} a month until you cancel. You need a card to start.`
						) : (
							`${length} of Clipify Pro, to show your best Twitch clips on stream. No card needed, and it ends by itself.`
						)}
					</p>
				</div>
				<div className='relative mb-7 mt-auto pt-12 sm:mb-10'>
					<GiftBox theme={theme} isOpen={Boolean(result) || isOver} months={months} taps={taps} isWaiting={pending && isUnwrapping} className='relative h-60 w-auto max-w-full sm:h-72' />
					{isUnwrapping ? <Button aria-label='Unwrap the present' variant='ghost' className='absolute inset-0 m-auto size-full touch-manipulation rounded-3xl bg-transparent ring-offset-0 hover:bg-transparent data-[focus-visible=true]:ring-white' onPress={tap} /> : null}
				</div>
				<SceneMotion effect={effect} count={7} isNear />
			</section>
			<section className={`px-6 pb-10 pt-2 text-foreground ${colors.isGroundLight ? "light" : "dark"}`} style={groundStyle(theme)}>
				<div className='flex flex-col items-center gap-5' style={groundButtonStyle(theme)}>
					{isUnwrapping ? (
						<p role='status' className='text-lg font-semibold'>
							{HINTS[taps]}
						</p>
					) : null}
					{message && !result && renewsAt && view === "ready" ? (
						<figure className='flex w-full max-w-lg flex-col gap-2 rounded-2xl bg-surface p-5'>
							<blockquote className='whitespace-pre-line text-pretty wrap-anywhere text-lg'>{message}</blockquote>
							<figcaption className='text-sm text-muted'>{sender}</figcaption>
						</figure>
					) : null}
					{isPreview && result ? null : result ? (
						<Link href='/dashboard' className={buttonVariants({ size: "lg" })}>
							Go to your dashboard
						</Link>
					) : isOver ? (
						<Link href='/' className={buttonVariants({ size: "lg" })}>
							Discover Clipify
						</Link>
					) : view === "own" ? (
						<div className='flex w-full max-w-lg flex-col items-center gap-5 rounded-3xl bg-surface p-5 shadow-lg sm:p-6'>
							<GiftMessage url={url} theme={theme} message={message} onChange={setMessage} />
							<CopyGiftLink url={url} />
							<Button variant='ghost' onPress={() => showPreview(true)}>
								See what your friend will see
							</Button>
						</div>
					) : view === "unpaid" ? null : view === "signed-out" ? (
						<Link href={`/login?returnUrl=${encodeURIComponent(`/gift/${code}`)}`} className={buttonVariants({ size: "lg", className: "gap-2" })}>
							<IconBrandTwitch aria-hidden='true' className='size-5' />
							Sign in with Twitch to open it
						</Link>
					) : (
						<>
							{renewsAt ? (
								<Button size='lg' isPending={pending} onPress={() => void open()}>
									<IconGiftFilled aria-hidden='true' className='size-5' />
									Continue to checkout
								</Button>
							) : (
								<Button variant='ghost' isPending={pending} onPress={openNow}>
									Just open it
								</Button>
							)}
							{problem ? (
								<p role='alert' className='max-w-sm text-pretty rounded-2xl bg-surface px-4 py-3 text-sm text-danger'>
									{PROBLEMS[problem]}
								</p>
							) : null}
						</>
					)}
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
