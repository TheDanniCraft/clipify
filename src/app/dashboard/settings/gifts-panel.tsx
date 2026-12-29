"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Link, Separator, Spinner } from "@heroui/react";
import { IconCheck, IconCopy, IconGift, IconGiftFilled } from "@tabler/icons-react";
import { getOwnGifts, renewGiftLink } from "@actions/gifts";
import { useCopy } from "@components/gift/copyGiftLink";
import GiftScene, { skyStyle } from "@components/gift/giftScene";
import { GIFTS_CHANGED_EVENT, giftLength, openGiftWindow, type OwnGifts, type SentGift } from "@lib/gifts";
import { themeById } from "@lib/giftThemes";

const rowClass = "flex flex-wrap items-center gap-x-4 gap-y-3 py-4";

function Thumbnail({ theme: id }: { theme: string }) {
	const theme = themeById(id);
	return (
		<span aria-hidden='true' className='relative h-14 w-20 shrink-0 overflow-hidden rounded-lg' style={skyStyle(theme)}>
			<GiftScene isSmall theme={theme} />
		</span>
	);
}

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
	const status = gift.isClaimed ? "Claimed" : isAsking ? "The old link stops working." : copied === "failed" ? "Copying didn't work, try again" : state === "replaced" ? "New link is ready" : state === "failed" ? "That didn't work. Maybe it was just opened." : "Not claimed yet";
	return (
		<li className={rowClass}>
			<Thumbnail theme={gift.theme} />
			<div className='min-w-0 flex-1'>
				<p className='font-medium'>{giftLength(gift.months)} of Pro</p>
				<p role='status' className='text-sm text-muted'>
					{status}
				</p>
			</div>
			{gift.isClaimed ? null : (
				<div className='flex items-center gap-2 max-sm:w-full'>
					{isAsking ? (
						<>
							<Button size='sm' variant='tertiary' isDisabled={state === "replacing"} onPress={() => setState("idle")}>
								Keep it
							</Button>
							<Button size='sm' isPending={state === "replacing"} onPress={() => void replace()}>
								Replace link
							</Button>
						</>
					) : (
						<>
							<Link href={gift.url} target='_blank' className='px-2 text-sm'>
								View
							</Link>
							<Button size='sm' variant='tertiary' onPress={() => setState("asking")}>
								New link
							</Button>
							<Button size='sm' variant='secondary' onPress={() => void copy(gift.url)}>
								{copied === "yes" ? <IconCheck aria-hidden='true' className='size-4' /> : <IconCopy aria-hidden='true' className='size-4' />}
								{copied === "yes" ? "Copied" : "Copy link"}
							</Button>
						</>
					)}
				</div>
			)}
		</li>
	);
}

/** Every gift someone can still pack or has given. New ones are made in the window behind "Gift now". */
export default function GiftsPanel() {
	const [own, setOwn] = useState<OwnGifts | null>(null);
	const [hasFailed, setHasFailed] = useState(false);

	const load = useCallback(
		() =>
			getOwnGifts()
				.then((result) => {
					setOwn(result);
					setHasFailed(false);
				})
				.catch(() => setHasFailed(true)),
		[],
	);
	useEffect(() => {
		void load();
		window.addEventListener(GIFTS_CHANGED_EVENT, load);
		return () => window.removeEventListener(GIFTS_CHANGED_EVENT, load);
	}, [load]);

	const isEmpty = own && !own.free.length && !own.gifts.length;
	return (
		<Card className='mt-4'>
			<Card.Header className='flex flex-row flex-wrap items-center justify-between gap-3'>
				<div>
					<h2 className='text-xl font-semibold'>Gifts</h2>
					<p className='text-sm text-muted'>Send each link to a friend. If one gets into the wrong hands, replace it with a new one.</p>
				</div>
				{own && (own.free.length || own.options.length) ? (
					<Button onPress={() => openGiftWindow()}>
						<IconGiftFilled aria-hidden='true' className='size-5' />
						Gift now
					</Button>
				) : null}
			</Card.Header>
			<Separator />
			<Card.Content>
				{hasFailed && !own ? (
					<div role='alert' className='flex flex-col items-center gap-3 py-8 text-center'>
						<p className='text-sm text-muted'>Your gifts didn&apos;t load.</p>
						<Button size='sm' variant='secondary' onPress={() => void load()}>
							Try again
						</Button>
					</div>
				) : !own ? (
					<div className='flex justify-center py-8'>
						<Spinner aria-label='Loading your gifts' />
					</div>
				) : isEmpty ? (
					<div className='flex flex-col items-center gap-2 py-8 text-center text-muted'>
						<IconGift aria-hidden='true' className='size-8' />
						<p className='text-sm'>No gifts yet. The ones you give will show up here.</p>
					</div>
				) : (
					<ul aria-label='Your gifts' className='divide-y divide-separator'>
						{own.free.map(({ id, months }) => (
							<li key={id} className={rowClass}>
								<Thumbnail theme={own.themes[0]!} />
								<div className='min-w-0 flex-1'>
									<p className='font-medium'>{giftLength(months)} of Pro</p>
									<p className='text-sm text-muted'>Free, not packed yet</p>
								</div>
								<Button size='sm' onPress={() => openGiftWindow(id)}>
									Pack it
								</Button>
							</li>
						))}
						{own.gifts.map((gift, index) => (
							// The place stays the same when a gift gets a new link.
							<GiftRow key={`${own.gifts.length}-${index}`} gift={gift} onReplace={(renewed) => setOwn((before) => before && { ...before, gifts: before.gifts.map((other) => (other.code === gift.code ? renewed : other)) })} />
						))}
					</ul>
				)}
			</Card.Content>
		</Card>
	);
}
