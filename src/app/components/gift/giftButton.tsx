"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Chip, Label, Link, Radio, RadioGroup } from "@heroui/react";
import { IconCheck, IconCopy, IconGift, IconGiftFilled } from "@tabler/icons-react";
import { buyGift, createFreeGift, getOwnGifts, renewGiftLink } from "@actions/gifts";
import ControlledModal from "@components/controlledModal";
import { giftLength, type GiftOption, type OwnGifts, type SentGift } from "@lib/gifts";
import { themeById, type GiftTheme } from "@lib/giftThemes";
import CopyGiftLink, { useCopy } from "./copyGiftLink";
import GiftMessage, { PackedMessage } from "./giftMessage";
import { GiftStage, PACKING, PACKED_TIME, type PackStep } from "./giftBox";
import GiftScene, { groundButtonStyle, skyStyle, windowStyle } from "./giftScene";
import GiftThemePicker from "./giftThemePicker";

function LengthPicker({ options, value, onChange }: { options: GiftOption[]; value: number; onChange: (months: number) => void }) {
	return (
		<RadioGroup value={String(value)} onChange={(months) => onChange(Number(months))} variant='secondary' className='w-full'>
			<Label className='mb-1'>How long?</Label>
			{options.map(({ months, formatted, savings }) => (
				<Radio key={months} value={String(months)} className='mt-0!'>
					<Radio.Content className={`flex w-full items-center gap-2 rounded-xl border-2 px-4 py-4 font-semibold transition-colors ${months === value ? "border-accent bg-accent/10" : "border-separator text-muted"}`}>
						<Radio.Control className='sr-only'>
							<Radio.Indicator />
						</Radio.Control>
						{giftLength(months)}
						{savings ? (
							<Chip size='sm' color='success' variant='soft'>
								Save {savings}%
							</Chip>
						) : null}
						<span className='ml-auto'>{formatted}</span>
					</Radio.Content>
				</Radio>
			))}
		</RadioGroup>
	);
}

const rowClass = "flex items-center gap-3 py-3";
const Thumbnail = ({ theme }: { theme: GiftTheme }) => (
	<span aria-hidden='true' className='relative h-12 w-16 shrink-0 overflow-hidden rounded-lg' style={skyStyle(theme)}>
		<GiftScene theme={theme} />
	</span>
);

function GiftRow({ gift, onReplace }: { gift: SentGift; onReplace: (gift: SentGift) => void }) {
	const { copied, copy } = useCopy();
	const [state, setState] = useState<"idle" | "asking" | "replacing" | "replaced" | "failed">("idle");
	async function replace() {
		setState("replacing");
		const renewed = await renewGiftLink(gift.code).catch(() => null);
		setState(renewed ? "replaced" : "failed");
		if (renewed) onReplace(renewed);
	}
	const isAsking = state === "asking" || state === "replacing";
	const status = gift.isClaimed ? "Claimed" : copied === "failed" ? "Copying didn't work, try again" : isAsking ? "The old link stops working." : state === "replaced" ? "New link is ready" : state === "failed" ? "That didn't work. Maybe it was just opened." : "Not claimed yet";
	return (
		<li className={rowClass}>
			<Thumbnail theme={themeById(gift.theme)} />
			<div className='min-w-0 flex-1'>
				<p className='font-medium'>{giftLength(gift.months)}</p>
				<p role='status' className='text-sm text-muted'>
					{status}
				</p>
				{gift.isClaimed || isAsking ? null : (
					<div className='mt-1 flex gap-3'>
						<Link href={gift.url} target='_blank' className='text-sm'>
							View
						</Link>
						<Link className='text-sm' onPress={() => setState("asking")}>
							New link
						</Link>
					</div>
				)}
				{isAsking ? (
					<div className='mt-2 flex gap-2'>
						<Button size='sm' isPending={state === "replacing"} onPress={() => void replace()}>
							Replace link
						</Button>
						<Button size='sm' variant='tertiary' isDisabled={state === "replacing"} onPress={() => setState("idle")}>
							Keep it
						</Button>
					</div>
				) : null}
			</div>
			{gift.isClaimed || isAsking ? null : (
				<Button size='sm' variant='secondary' className='shrink-0' onPress={() => void copy(gift.url)}>
					{copied === "yes" ? <IconCheck aria-hidden='true' className='size-4' /> : <IconCopy aria-hidden='true' className='size-4' />}
					{copied === "yes" ? "Copied" : "Copy link"}
				</Button>
			)}
		</li>
	);
}

/** One thing at a time: how long (only when buying), the look, and the words. */
type Page = "length" | "theme" | "message";

/** What the window shows: giving a free gift, buying one, or everything the sender has. */
type View = "free" | "buy" | "list";

/** Lets creators give Pro away: a free gift they have, or one they buy. The address "?gift=1" opens it directly. */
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

	if (!own || (!own.free.length && !own.gifts.length && !own.options.length)) return null;
	const { free, gifts, options, themes } = own;
	const next = free.find(({ id }) => id === chosenFree) ?? free[0];
	const view = chosenView ?? (next ? "free" : gifts.length ? "list" : "buy");
	const step = created ? "created" : view === "free" && next ? "free" : view === "buy" && options.length ? "buy" : "list";
	const theme = themeById(created?.theme ?? chosenTheme ?? themes[0]);
	const packing = step === "free" ? PACKING[packStep] : undefined;
	const { words } = theme;
	const selected = options.find((option) => option.months === months) ?? options[0];
	const label = next ? "Give a present" : options.length ? "Gift Pro" : "Your gifts";

	const pages: Page[] = [...(step === "buy" ? (["length"] as const) : []), ...(themes.length > 1 ? (["theme"] as const) : []), "message"];
	const page = step === "free" || step === "buy" ? pages[pageIndex] : undefined;

	function show(target: View | null) {
		setCreated(null);
		setPackStep("write");
		setProblem("");
		setPageIndex(0);
		setChosenView(target);
	}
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
		setOwn((before) => before && { ...before, free: before.free.filter((other) => other.id !== id), gifts: [gift, ...before.gifts.filter((other) => other.code !== gift.code)] });
	}
	const replaceGift = (code: string, gift: SentGift) => setOwn((before) => before && { ...before, gifts: before.gifts.map((other) => (other.code === code ? gift : other)) });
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
		list: ["Your gifts", gifts.length ? "Send each link to a friend. If one gets into the wrong hands, replace it with a new one." : ""],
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
			<ControlledModal isOpen={isOpen} onOpenChange={setIsOpen} ariaLabel={label} size='lg' dialogClassName={`p-0 sm:max-w-3xl *:data-[slot=modal-close-trigger]:z-10 ${packing ? "overflow-hidden" : "overflow-y-auto"}`}>
				{/* The scene lies above this space, and above everything else while the sender packs. */}
				<div ref={top} className='h-60 shrink-0 sm:hidden' />
				<GiftStage theme={theme} isOpen={step === "list"} step={packing ? packStep : step === "free" || step === "buy" ? "write" : "done"} onPlace={packing ? placePiece : undefined} months={(step === "buy" ? selected?.months : (created ?? next)?.months) ?? 1}>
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
						</div>
					) : null}
					{step === "list" ? (
						<ul aria-label='Your gifts' className='-mr-2 divide-y divide-separator overflow-y-auto pr-2 sm:max-h-84'>
							{free.map(({ id, months }) => (
								<li key={id} className={rowClass}>
									<Thumbnail theme={theme} />
									<div className='min-w-0 flex-1'>
										<p className='font-medium'>{giftLength(months)}</p>
										<p className='text-sm text-muted'>Free, not packed yet</p>
									</div>
									<Button
										size='sm'
										className='shrink-0'
										onPress={() => {
											setChosenFree(id);
											show("free");
										}}
									>
										Pack it
									</Button>
								</li>
							))}
							{gifts.map((gift, index) => (
								// The place stays the same when a gift gets a new link.
								<GiftRow key={index} gift={gift} onReplace={(renewed) => replaceGift(gift.code, renewed)} />
							))}
						</ul>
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
						) : step !== "list" && gifts.length ? (
							<Button variant='tertiary' onPress={() => show("list")}>
								Your gifts
							</Button>
						) : step === "free" && options.length ? (
							<Button variant='tertiary' onPress={() => show("buy")}>
								Gift more Pro
							</Button>
						) : (
							<span />
						)}
						{created && next ? (
							<Button variant='tertiary' onPress={() => show("free")}>
								Give another free gift
							</Button>
						) : !page && options.length ? (
							<Button variant={step === "list" ? "primary" : "tertiary"} onPress={() => show("buy")}>
								Gift more Pro
							</Button>
						) : null}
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
