"use client";

import { useEffect, useState } from "react";
import { Button, Link } from "@heroui/react";
import { IconCheck, IconCopy, IconGift, IconGiftFilled } from "@tabler/icons-react";
import { buyGift, createFreeGift, getOwnGifts } from "@actions/gifts";
import ControlledModal from "@components/controlledModal";
import { DEFAULT_GIFT_THEME, giftLength, type FreeGift, type GiftOption, type OwnGifts, type SentGift } from "@lib/gifts";
import { giftTheme, type GiftTheme } from "@lib/giftThemes";
import CopyGiftLink, { useCopy } from "./copyGiftLink";
import GiftMessage from "./giftMessage";
import { GiftStage } from "./giftBox";
import { windowStyle } from "./giftScene";
import GiftThemePicker, { TilePicker } from "./giftThemePicker";

type ThemeChoice = { themes: GiftTheme[]; theme: GiftTheme; onThemeChange: (theme: GiftTheme) => void };

function BuyGift({ options, themes, theme, onThemeChange }: { options: GiftOption[] } & ThemeChoice) {
	const [months, setMonths] = useState(String((options.find((option) => option.months === 3) ?? options[0]!).months));
	const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");
	const selected = options.find((option) => String(option.months) === months)!;

	async function buy() {
		setStatus("pending");
		const result = await buyGift(selected.months, theme).catch(() => ({ ok: false as const }));
		if (result.ok) window.location.assign(result.url);
		else setStatus("failed");
	}

	return (
		<div className='flex w-full flex-col gap-6 text-left'>
			<TilePicker label='How long?' value={months} onChange={setMonths} tiles={options.map((option) => ({ value: String(option.months), name: giftLength(option.months) }))} />
			<GiftThemePicker themes={themes} value={theme} onChange={onThemeChange} />
			<div className='flex items-center justify-between gap-4 max-sm:flex-col max-sm:items-stretch'>
				<div>
					<p className='text-3xl font-bold tracking-tight'>{selected.formatted}</p>
					<p className='text-sm text-muted'>One-time payment</p>
				</div>
				<Button size='lg' isPending={status === "pending"} onPress={() => void buy()}>
					Continue to checkout
				</Button>
			</div>
			{status === "failed" ? (
				<p role='alert' className='text-sm text-danger'>
					The checkout didn&apos;t open. Try again in a moment.
				</p>
			) : null}
		</div>
	);
}

function GiftRow({ gift }: { gift: SentGift }) {
	const { copied, copy } = useCopy();
	return (
		<li className='flex items-center justify-between gap-3 py-2.5'>
			<div className='min-w-0'>
				<p className='font-medium'>{giftLength(gift.months)}</p>
				<p className='text-sm text-muted'>{gift.isClaimed ? "Claimed" : copied === "failed" ? "Copying didn't work, try again" : "Not claimed yet"}</p>
			</div>
			{gift.isClaimed ? null : (
				<div className='flex shrink-0 items-center gap-3'>
					<Link href={gift.url} target='_blank' className='text-sm text-muted'>
						Add a message
					</Link>
					<Button size='sm' variant='secondary' onPress={() => void copy(gift.url)}>
						{copied === "yes" ? <IconCheck aria-hidden='true' className='size-4' /> : <IconCopy aria-hidden='true' className='size-4' />}
						{copied === "yes" ? "Copied" : "Copy link"}
					</Button>
				</div>
			)}
		</li>
	);
}

/** The click that uses up a free gift and turns it into a link. */
function RedeemGift({ gift, themes, theme, onThemeChange, onCreated }: { gift: FreeGift; onCreated: (gift: SentGift) => void } & ThemeChoice) {
	const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");

	async function create() {
		setStatus("pending");
		const created = await createFreeGift(gift.id, theme).catch(() => null);
		if (created) onCreated(created);
		else setStatus("failed");
	}

	return (
		<>
			{gift.theme ? null : <GiftThemePicker themes={themes} value={theme} onChange={onThemeChange} />}
			<Button size='lg' fullWidth isPending={status === "pending"} onPress={() => void create()}>
				<IconGiftFilled aria-hidden='true' className='size-5' />
				Create gift link
			</Button>
			{status === "failed" ? (
				<p role='alert' className='text-sm text-danger'>
					The link wasn&apos;t created. Try again in a moment.
				</p>
			) : null}
		</>
	);
}

/** Lets creators give Pro away: a free gift they have, or one they buy. The address "?gift=1" opens it directly. */
export default function GiftButton() {
	const [own, setOwn] = useState<OwnGifts | null>(null);
	const [isOpen, setIsOpen] = useState(false);
	const [wantsToBuy, setWantsToBuy] = useState(false);
	const [created, setCreated] = useState<SentGift | null>(null);
	const [chosenTheme, setChosenTheme] = useState<GiftTheme | null>(null);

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
	const { free, gifts, options, campaign } = own;
	// A running campaign brings its theme along and starts with it.
	const themes = [...new Set([campaign?.theme ?? DEFAULT_GIFT_THEME, DEFAULT_GIFT_THEME])];
	const next = free[0];
	const step = created ? "created" : next && !wantsToBuy ? "free" : options.length ? "buy" : "list";
	const theme = created?.theme ?? (step === "free" ? next?.theme : null) ?? chosenTheme ?? themes[0]!;
	const { words } = giftTheme(theme);
	const ownWords = campaign?.theme === theme ? campaign : null;
	const others = gifts.filter((gift) => gift.url !== created?.url);
	const label = next ? "Give a present" : "Gift Pro";

	function restart(toBuy: boolean) {
		setCreated(null);
		setWantsToBuy(toBuy);
	}
	function keep(gift: SentGift) {
		setCreated(gift);
		setOwn({ ...own!, free: free.slice(1), gifts: [gift, ...gifts] });
	}

	const title = { created: "Your gift is ready to send", free: free.length > 1 ? `You have ${free.length} free gifts` : "You have a free gift", buy: ownWords?.title ?? words.title, list: "Your gifts" }[step];
	const text = {
		created: `Send the link to a friend. The first person to open it gets ${giftLength(created?.months ?? 1)} of Pro.`,
		free: `${words.greeting ? `${words.greeting} ` : ""}Give ${giftLength(next?.months ?? 1)} of Clipify Pro to a friend. It costs you nothing.`,
		buy: `${ownWords?.text ?? words.text} You get a link to send them, and nothing renews.`,
		list: "",
	}[step];

	return (
		<>
			<Button
				aria-label={label}
				variant={next ? "primary" : "secondary"}
				className='shrink-0 max-sm:px-2.5'
				onPress={() => {
					restart(false);
					setIsOpen(true);
				}}
			>
				{next ? <IconGiftFilled aria-hidden='true' className='size-5' /> : <IconGift aria-hidden='true' className='size-5' />}
				<span className='max-sm:hidden'>{label}</span>
			</Button>
			<ControlledModal isOpen={isOpen} onOpenChange={setIsOpen} ariaLabel={label} size='md' dialogClassName='overflow-y-auto p-0'>
				<GiftStage theme={theme} isOpen={step === "list"} className='h-48 shrink-0 px-6 pb-4 pt-8' />
				<div className='flex flex-col items-center gap-5 p-6 text-center sm:px-8 sm:pb-8' style={windowStyle(theme)}>
					<div className='flex flex-col gap-2' role='status'>
						<h2 className='text-balance text-2xl font-bold tracking-tight'>{title}</h2>
						{text ? <p className='text-pretty text-muted'>{text}</p> : null}
					</div>
					{created ? (
						<>
							<GiftMessage url={created.url} theme={theme} message={created.message} onChange={(message) => setCreated({ ...created, message })} />
							<CopyGiftLink url={created.url} autoFocus />
							<Link href={`${created.url}?preview=1`} target='_blank' className='text-sm text-muted'>
								See what your friend will see
							</Link>
						</>
					) : step === "free" && next ? (
						<RedeemGift key={next.id} gift={next} themes={themes} theme={theme} onThemeChange={setChosenTheme} onCreated={keep} />
					) : step === "buy" ? (
						<BuyGift options={options} themes={themes} theme={theme} onThemeChange={setChosenTheme} />
					) : null}
					{created && next ? (
						<Link className='text-sm text-muted' onPress={() => restart(false)}>
							Give another free gift
						</Link>
					) : options.length && step !== "buy" ? (
						<Link className='text-sm text-muted' onPress={() => restart(true)}>
							Gift more Pro
						</Link>
					) : null}
					{others.length ? (
						<section aria-label='Your gifts' className='w-full border-t border-separator pt-3 text-left'>
							{step === "list" ? null : <h3 className='text-sm font-medium text-muted'>Your gifts</h3>}
							<ul className='divide-y divide-separator'>
								{others.map((gift) => (
									<GiftRow key={gift.url} gift={gift} />
								))}
							</ul>
						</section>
					) : null}
				</div>
			</ControlledModal>
		</>
	);
}
