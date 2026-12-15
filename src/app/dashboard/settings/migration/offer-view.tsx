"use client";

import { IconCalendarEvent, IconCreditCard, IconGift, IconLock, IconRosetteDiscountCheck, IconShieldCheck } from "@tabler/icons-react";
import { Alert, Card, Chip } from "@heroui/react";
import LocalizedDate from "@components/localizedDate";
import type { MigrationOfferView, MigrationStage } from "@actions/billingMigration";
import MigrationAction, { type YearlyUpsell } from "./migration-action";
import { Benefit, cycleUnit, days, formatZero, Hero, SectionCard, SplitLayout, Steps, SummaryRow, type Step } from "./migration-parts";

type Cycle = "monthly" | "yearly";

/** Percent saved by paying yearly instead of twelve monthly payments, or null when yearly isn't cheaper. */
function yearlySaving(monthly: MigrationOfferView, yearly: MigrationOfferView) {
	const twelveMonths = monthly.price.amount * 12;
	if (!twelveMonths || yearly.price.amount >= twelveMonths) return null;
	return Math.round((1 - yearly.price.amount / twelveMonths) * 100);
}

function formatMoney(amount: number, currency: string) {
	return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);
}

export default function OfferView({ offer, yearly, openCycle, stage, cutoffAt }: { offer: MigrationOfferView; yearly: MigrationOfferView | null; openCycle: Cycle | null; stage: MigrationStage; cutoffAt: string | null }) {
	const percent = yearly ? yearlySaving(offer, yearly) : null;
	// A checkout that is already open keeps its cycle; otherwise monthly subscribers get one short yearly question.
	const yearlyUpsell: YearlyUpsell | null = yearly && percent && !openCycle ? { yearlyPrice: yearly.price.formatted, saving: formatMoney(offer.price.amount * 12 - yearly.price.amount, yearly.price.currency), percent } : null;
	const unit = cycleUnit(offer.cycle);
	const oldEndsLater = Boolean(offer.stripePeriodEnd && offer.stripeAction !== "cancel_now");
	const steps: Step[] = [
		{ key: "card", title: "Enter your card", description: "On the new checkout. It's verified without a charge.", when: "Today", state: "current" },
		oldEndsLater ? { key: "old", title: "Old subscription ends", description: "It doesn't renew, so you're never charged twice.", when: <LocalizedDate value={offer.stripePeriodEnd!} />, state: "upcoming" } : { key: "old", title: "Old subscription closes", description: "It's closed right away, so it can't charge you again.", when: "When you move", state: "upcoming" },
		{ key: "charge", title: "First charge", description: `${offer.price.formatted} per ${unit} from then on.`, when: <LocalizedDate value={offer.firstChargeAt} />, state: "upcoming" },
	];

	const hero = (
		<Hero
			eyebrow={
				cutoffAt ? (
					<Chip color='danger' variant='soft' size='sm' className='self-start'>
						Move by <LocalizedDate value={cutoffAt} />
					</Chip>
				) : null
			}
			title={
				offer.bonusDays > 0 ? (
					<>
						Keep Pro, plus <span className='text-success'>{days(offer.bonusDays)} free</span>
					</>
				) : (
					"Keep Pro on the new checkout"
				)
			}
		>
			Your card can&apos;t be moved for you, so enter it once on the new checkout and your subscription carries on{offer.legacyPrice ? " at your current price" : ""}. The days you already paid for carry over too.
		</Hero>
	);

	const summary = (
		<Card>
			<Card.Content className='gap-0 p-1 sm:p-2'>
				<div className='flex items-center justify-between gap-3'>
					<div>
						<p className='text-xs font-medium uppercase tracking-wide text-muted'>Summary</p>
						<p className='mt-1 text-lg font-semibold'>Clipify Pro, {offer.cycle}</p>
					</div>
					{offer.legacyPrice ? (
						<Chip color='success' variant='soft' size='sm'>
							<IconLock aria-hidden='true' size={14} />
							Price locked
						</Chip>
					) : null}
				</div>
				<div className='mt-3 divide-y divide-border border-y border-border'>
					<SummaryRow label='Your price' hint={offer.legacyPrice ? "Kept for as long as you stay subscribed" : undefined}>
						{offer.legacyPrice && offer.standardPrice.amount > offer.price.amount ? (
							<span className='mr-1.5 text-muted line-through'>
								<span className='sr-only'>Instead of </span>
								{offer.standardPrice.formatted}
							</span>
						) : null}
						{offer.price.formatted} / {unit}
					</SummaryRow>
					<SummaryRow label='Paid days carried over'>{days(offer.remainingDays)}</SummaryRow>
					{offer.bonusDays ? (
						<SummaryRow label='Bonus for moving'>
							<span className='text-success'>+ {days(offer.bonusDays)} free</span>
						</SummaryRow>
					) : null}
					<SummaryRow label='First charge'>
						<LocalizedDate value={offer.firstChargeAt} />
					</SummaryRow>
				</div>
				<div className='flex items-end justify-between gap-4 py-4'>
					<p className='font-medium'>Due today</p>
					<p className='text-3xl font-semibold tabular-nums'>{formatZero(offer.price.currency)}</p>
				</div>
				{offer.blockedUntil ? (
					<Alert status='warning' className='mb-3'>
						<Alert.Indicator />
						<Alert.Content>
							<Alert.Title>Available right after your renewal</Alert.Title>
							<Alert.Description>
								Your subscription renews in the next two days. To avoid a double charge, you can move from <LocalizedDate value={offer.blockedUntil} showTime />.
							</Alert.Description>
						</Alert.Content>
					</Alert>
				) : null}
				<MigrationAction fullWidth cycle={openCycle ?? offer.cycle} yearlyUpsell={yearlyUpsell} label={stage === "checkout_open" ? "Continue to checkout" : "Move my subscription"} isDisabled={Boolean(offer.blockedUntil)} />
				<p className='mt-3 flex items-start gap-2 text-xs text-muted'>
					<IconShieldCheck aria-hidden='true' size={16} className='mt-px shrink-0' />
					<span>Nothing is charged today. Your old subscription stops renewing, so you&apos;re never charged twice.</span>
				</p>
			</Card.Content>
		</Card>
	);

	return (
		<SplitLayout hero={hero} summary={summary}>
			<SectionCard title='What you keep'>
				<ul className='grid gap-5 sm:grid-cols-2'>
					<Benefit icon={<IconRosetteDiscountCheck aria-hidden='true' size={18} />} title='Every Pro feature'>
						No break in between. Your overlays, playlists and settings stay as they are.
					</Benefit>
					<Benefit icon={<IconLock aria-hidden='true' size={18} />} title={`${offer.price.formatted} per ${unit}`}>
						{offer.legacyPrice ? `Your current price. New subscribers pay ${offer.standardPrice.formatted}.` : "The same price you pay today."}
					</Benefit>
					<Benefit icon={<IconCalendarEvent aria-hidden='true' size={18} />} title={`${days(offer.remainingDays)} you already paid for`}>
						They carry over, so you don&apos;t pay for the same time twice.
					</Benefit>
					{offer.bonusDays ? (
						<Benefit icon={<IconGift aria-hidden='true' size={18} />} title={`${days(offer.bonusDays)} on us`}>
							A thank you for moving. They&apos;re added before your first charge.
						</Benefit>
					) : (
						<Benefit icon={<IconCreditCard aria-hidden='true' size={18} />} title='One card entry'>
							That&apos;s all it takes. Everything else moves by itself.
						</Benefit>
					)}
				</ul>
			</SectionCard>
			<SectionCard title='How it works'>
				<Steps steps={steps} label='What happens when you move' />
			</SectionCard>
		</SplitLayout>
	);
}
