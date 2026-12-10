"use client";
import { useSyncExternalStore } from "react";
import { Card, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconPlayerPlayFilled } from "@tabler/icons-react";
import { CLIPPED_YEAR, isClippedSeason } from "@lib/clipped/recap";

const WEEKS = 26;
/** Evenly scattered but repeatable, like the calendar inside the recap. */
const strength = (cell: number) => Math.abs((Math.sin(cell * 12.9898) * 43758.5453) % 1);

/** The way into the recap while it is new. */
export default function ClippedBanner() {
	const isVisible = useSyncExternalStore(
		() => () => undefined,
		() => isClippedSeason(new Date()),
		() => false,
	);
	if (!isVisible) return null;
	return (
		<Card aria-label={`Clipped ${CLIPPED_YEAR}`} className='relative isolate overflow-hidden bg-[linear-gradient(120deg,#9c2494,#6512c4_45%,#4300d2)] text-white md:p-8'>
			<div aria-hidden='true' className='absolute inset-y-0 right-0 -z-10 grid w-1/2 grid-flow-col grid-rows-7 content-center justify-end gap-1.5 pr-8 [mask-image:linear-gradient(90deg,transparent,black_60%)] max-md:hidden' style={{ gridAutoColumns: "1fr" }}>
				{Array.from({ length: WEEKS * 7 }, (_, cell) => (
					<span key={cell} className='aspect-square rounded-[3px] bg-white' style={{ opacity: strength(cell) > 0.62 ? 0.25 + strength(cell) * 0.55 : 0.1 }} />
				))}
			</div>
			<Card.Header className='gap-2'>
				<Card.Title className='text-3xl font-bold leading-tight tracking-tight text-white md:text-4xl'>Clipped {CLIPPED_YEAR} is here</Card.Title>
				<Card.Description className='max-w-md text-base text-white/85'>Your year in clips, and the people who made them.</Card.Description>
			</Card.Header>
			<Card.Footer className='pt-2'>
				<Link href='/recap' className={buttonVariants({ className: "gap-2 bg-white text-[#4300d2] hover:bg-white/90" })}>
					<IconPlayerPlayFilled className='size-4' aria-hidden='true' />
					Watch your recap
				</Link>
			</Card.Footer>
		</Card>
	);
}
