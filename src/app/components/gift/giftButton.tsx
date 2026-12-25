"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Chip, Label, Link, Radio, RadioGroup } from "@heroui/react";
import { IconGift, IconGiftFilled } from "@tabler/icons-react";
import { buyGift, createFreeGift, getOwnGifts } from "@actions/gifts";
import ControlledModal from "@components/controlledModal";
import { GIFTS_CHANGED_EVENT, giftLength, giftSaving, OPEN_GIFT_WINDOW_EVENT, type GiftOption, type OwnGifts, type SentGift } from "@lib/gifts";
import { themeById } from "@lib/giftThemes";
import CopyGiftLink from "./copyGiftLink";
import GiftMessage, { PackedMessage } from "./giftMessage";
import { GiftStage, PACKING, PACKED_TIME, type PackStep } from "./giftBox";
import { groundButtonStyle, windowStyle } from "./giftScene";
import GiftThemePicker from "./giftThemePicker";

function LengthPicker({ options, value, onChange }: { options: GiftOption[]; value: number; onChange: (months: number) => void }) {
	return (
		<RadioGroup value={String(value)} onChange={(months) => onChange(Number(months))} variant='secondary' className='w-full'>
			<Label className='mb-1'>How long?</Label>
			{options.map((option) => {
				const saving = giftSaving(option);
				return (
					<Radio key={option.months} value={String(option.months)} className='mt-0!'>
						<Radio.Content className={`flex min-h-16 w-full items-center gap-2 rounded-xl border-2 px-4 py-2 font-semibold transition-colors ${option.months === value ? "border-accent bg-accent/10" : "border-separator text-muted"}`}>
							<Radio.Control className='sr-only'>
								<Radio.Indicator />
							</Radio.Control>
							{giftLength(option.months)}
							{saving ? (
								<Chip size='sm' color='success' variant='primary'>
									{saving}
								</Chip>
							) : null}
							<span className='ml-auto flex flex-col items-end'>
								<span className='text-lg leading-tight text-foreground'>{option.formatted}</span>
								{option.regular ? (
									<span className='text-sm font-medium leading-tight text-danger'>
										<span className='sr-only'>instead of </span>
										<s>{option.regular}</s>
									</span>
								) : null}
							</span>
						</Radio.Content>
					</Radio>
				);
			})}
		</RadioGroup>
	);
}

/** One thing at a time: how long (only when buying), the look, and the words. */
type Page = "length" | "theme" | "message";

type View = "free" | "buy";

/** Lets creators give Pro away: a free gift they have, or one they buy. What they gave is listed in the settings. The address "?gift=1" opens it directly. */
export default function GiftButton() {
	const [own, setOwn] = useState<OwnGifts | null>(null);
	const [isOpen, setIsOpen] = useState(false);
	const [chosenView, setChosenView] = useState<View | null>(null);
	const [chosenFree, setChosenFree] = useState<string | null>(null);
	const [created, setCreated] = useState<SentGift | null>(null);
	const [packStep, setPackStep] = useState<PackStep>("write");
	const [problem, setProblem] = useState("");
	const [isPaying, setIsPaying] = useState(false);
	const [pageIndex, setPageIndex] = useState(0);
	const top = useRef<HTMLDivElement>(null);
	const [message, setMessage] = useState("");
	const [months, setMonths] = useState(3);
	const [chosenTheme, setChosenTheme] = useState<string | null>(null);

	function show(target: View | null, freeGift: string | null = null) {
		setCreated(null);
		setPackStep("write");
		setProblem("");
		setPageIndex(0);
		setChosenView(target);
		setChosenFree(freeGift);
	}

	useEffect(() => {
		let current = true;
		void getOwnGifts()
			.then((result) => {
				if (!current) return;
				setOwn(result);
				const address = new URL(window.location.href);
				if (!address.searchParams.has("gift")) return;
				setIsOpen(true);
				// Reloading the page later shouldn't open the window again.
				address.searchParams.delete("gift");
				window.history.replaceState(window.history.state, "", address);
			})
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, []);

	useEffect(() => {
		const open = (event: Event) => {
			show(null, (event as CustomEvent<{ freeGiftId?: string }>).detail?.freeGiftId ?? null);
			setIsOpen(true);
		};
		window.addEventListener(OPEN_GIFT_WINDOW_EVENT, open);
		return () => window.removeEventListener(OPEN_GIFT_WINDOW_EVENT, open);
	}, []);

	if (!own || (!own.free.length && !own.options.length && !created)) return null;
	const { free, options, themes } = own;
	const next = free.find(({ id }) => id === chosenFree) ?? free[0];
	const view = chosenView ?? (next ? "free" : "buy");
	const step = created ? "created" : (view === "free" || !options.length) && next ? "free" : "buy";
	const theme = themeById(created?.theme ?? chosenTheme ?? themes[0]);
	const packing = step === "free" ? PACKING[packStep] : undefined;
	const { words } = theme;
	const selected = options.find((option) => option.months === months) ?? options[0];
	const label = "Gift now";

	const pages: Page[] = [...(step === "buy" ? (["length"] as const) : []), ...(themes.length > 1 ? (["theme"] as const) : []), "message"];
	const page = created ? undefined : pages[pageIndex];

	function startPacking() {
		setProblem("");
		top.current?.parentElement?.scrollTo?.({ top: 0 });
		setPackStep("card");
	}
	async function finish(id: string) {
		const [gift] = await Promise.all([createFreeGift(id, theme.id, message).catch(() => null), new Promise((resolve) => setTimeout(resolve, PACKED_TIME))]);
		setPackStep("write");
		if (!gift) return setProblem("Your gift wasn't packed. Try again in a moment.");
		setCreated(gift);
		setMessage("");
		setOwn((before) => before && { ...before, free: before.free.filter((other) => other.id !== id) });
		window.dispatchEvent(new Event(GIFTS_CHANGED_EVENT));
	}
	async function pay() {
		setProblem("");
		setIsPaying(true);
		const result = await buyGift(selected!.months, theme.id, message).catch(() => ({ ok: false as const }));
		if (result.ok) return window.location.assign(result.url);
		setProblem("The checkout didn't open. Try again in a moment.");
		setIsPaying(false);
	}
	function goTo(index: number) {
		setProblem("");
		setPageIndex(index);
	}
	function placePiece() {
		if (!packing || !next || packStep === "done") return;
		setPackStep(packing.next);
		if (packing.next === "done") void finish(next.id);
	}

	const start = {
		created: ["Your gift is ready to send", `Send the link to a friend. The first person to open it gets ${giftLength(created?.months ?? 1)} of Pro.`],
		free: [free.length > 1 ? `You have ${free.length} free gifts` : "You have a free gift", `${words.greeting ? `${words.greeting} ` : ""}Give ${giftLength(next?.months ?? 1)} of Clipify Pro to a friend. It costs you nothing.`],
		buy: [words.title, `${words.text} You pay once, and nothing renews.`],
	}[step];
	const [title, text] = page && pageIndex > 0 ? { length: ["", ""], theme: ["Choose the look", "Your friend unwraps the gift in this scene."], message: ["Add a few words", step === "buy" ? "After paying, you pack the gift and get its link." : "Then you pack the gift and get its link."] }[page] : start;

	return (
		<>
			<Button
				aria-label={label}
				variant={next ? "primary" : "secondary"}
				className='shrink-0 max-sm:px-2.5'
				onPress={() => {
					show(null);
					setIsOpen(true);
				}}
			>
				{next ? <IconGiftFilled aria-hidden='true' className='size-5' /> : <IconGift aria-hidden='true' className='size-5' />}
				<span className='max-sm:hidden'>{label}</span>
			</Button>
			<ControlledModal
				isOpen={isOpen}
				onOpenChange={(open) => {
					setIsOpen(open);
					// With nothing left to give, the button goes away together with the window.
					if (!open && !next && !options.length) setCreated(null);
				}}
				ariaLabel={label}
				size='lg'
				dialogClassName={`p-0 sm:max-w-3xl *:data-[slot=modal-close-trigger]:z-10 ${packing ? "overflow-hidden" : "overflow-y-auto"}`}
			>
				{/* The scene lies above this space, and above everything else while the sender packs. */}
				<div ref={top} className='h-60 shrink-0 sm:hidden' />
				<GiftStage theme={theme} isOpen={false} step={packing ? packStep : created ? "done" : "write"} onPlace={packing ? placePiece : undefined} months={(step === "buy" ? selected?.months : (created ?? next)?.months) ?? 1}>
					{packing ? (
						<div className='relative flex w-full flex-1 flex-col items-center gap-2 px-12 pt-10 text-center text-white'>
							<div role='status' className='flex flex-col gap-1'>
								<h2 className='text-balance text-2xl font-bold tracking-tight'>{packing.title}</h2>
								<p className='text-pretty text-white/80'>{packing.text}</p>
							</div>
						</div>
					) : null}
				</GiftStage>
				{packing && packStep !== "done" ? (
					<div className='absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 p-5' style={groundButtonStyle(theme)}>
						<Button variant='tertiary' onPress={() => setPackStep("write")}>
							Back
						</Button>
						<Button onPress={placePiece}>Do it for me</Button>
					</div>
				) : null}
				<div inert={Boolean(packing)} className={`flex flex-col gap-5 p-6 max-sm:min-h-108 sm:ml-[50%] sm:min-h-140 sm:p-8 ${step === "created" ? "justify-center" : ""} ${packing ? "invisible" : ""}`} style={windowStyle(theme)}>
					<div className='flex flex-col gap-2 sm:pr-6' role='status'>
						<h2 className='text-balance text-2xl font-bold tracking-tight'>{title}</h2>
						{text ? <p className='text-pretty text-muted'>{text}</p> : null}
					</div>
					{created ? (
						<div className='flex w-full flex-col items-center gap-5'>
							<PackedMessage message={created.message} />
							<CopyGiftLink url={created.url} autoFocus />
							<Link href={`${created.url}?preview=1`} target='_blank' className='text-sm text-muted'>
								See what your friend will see
							</Link>
							<Link href='/dashboard/settings?tab=gifts' className='text-sm text-muted'>
								All your gifts
							</Link>
						</div>
					) : null}
					{page === "length" && selected ? <LengthPicker options={options} value={selected.months} onChange={setMonths} /> : null}
					{page === "theme" ? <GiftThemePicker themes={themes} value={theme.id} onChange={setChosenTheme} /> : null}
					{page === "message" ? <GiftMessage example={words.example} message={message} onChange={setMessage} /> : null}
					{problem ? (
						<p role='alert' className='text-sm text-danger'>
							{problem}
						</p>
					) : null}
					<div className={`flex items-center justify-between gap-3 ${step === "created" ? "" : "mt-auto pt-2"}`}>
						{page && pageIndex > 0 ? (
							<Button variant='tertiary' onPress={() => goTo(pageIndex - 1)}>
								Back
							</Button>
						) : created && next ? (
							<Button variant='tertiary' onPress={() => show("free")}>
								Give another free gift
							</Button>
						) : step !== "buy" && options.length ? (
							<Button variant='tertiary' onPress={() => show("buy")}>
								Gift more Pro
							</Button>
						) : step === "buy" && next ? (
							<Button variant='tertiary' onPress={() => show("free")}>
								Use your free gift
							</Button>
						) : (
							<span />
						)}
						{!page ? null : pageIndex < pages.length - 1 ? (
							<Button onPress={() => goTo(pageIndex + 1)}>Continue</Button>
						) : step === "buy" ? (
							<Button isPending={isPaying} onPress={() => void pay()}>
								Pay {selected?.formatted}
							</Button>
						) : (
							<Button onPress={startPacking}>
								<IconGiftFilled aria-hidden='true' className='size-5' />
								Pack it
							</Button>
						)}
					</div>
				</div>
			</ControlledModal>
		</>
	);
}
