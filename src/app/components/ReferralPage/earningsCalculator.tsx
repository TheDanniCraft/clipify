"use client";

import { useState } from "react";
import { Card, Label, Link, Slider } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowRight } from "@tabler/icons-react";
import { BillingProduct } from "@types";
import { creemProductSpec } from "@lib/creemCatalog";
import { referralProgram } from "@lib/referralProgram";

/** Subscriber counts on the slider. The last stop stands for a reach that gets custom terms. */
export const referralSteps = [10, 25, 50, 100, 250, 500, 1000] as const;
const customStep = referralSteps.length;
const numberFormat = new Intl.NumberFormat("en");

/** Commission per year, in the product currency, for `count` subscribers on one billing cycle. */
export function yearlyCommission(cycle: "monthly" | "yearly", count: number) {
	const spec = creemProductSpec(BillingProduct.Pro, cycle);
	const paymentsPerYear = cycle === "monthly" ? 12 : 1;
	const amount = (spec.price * referralProgram.commissionPercent * paymentsPerYear * count) / 100 / 100;
	return new Intl.NumberFormat("en", { style: "currency", currency: spec.currency, maximumFractionDigits: 0 }).format(amount);
}

type EarningsCalculatorProps = {
	contactUrl: string;
};

export default function EarningsCalculator({ contactUrl }: EarningsCalculatorProps) {
	const [step, setStep] = useState(3);
	const isCustom = step >= customStep;
	const count = isCustom ? referralSteps[referralSteps.length - 1] : referralSteps[step];

	return (
		<Card variant='secondary' className='mx-auto max-w-3xl p-6 sm:p-8'>
			<Slider minValue={0} maxValue={customStep} step={1} value={step} onChange={(value) => setStep(Array.isArray(value) ? value[0] : value)}>
				<Label className='text-base font-semibold'>How many streamers do you bring in?</Label>
				<Slider.Output className='tabular-nums text-muted'>{isCustom ? `More than ${numberFormat.format(count)}` : `${numberFormat.format(count)} on Pro`}</Slider.Output>
				<Slider.Track className='mt-4'>
					<Slider.Fill />
					<Slider.Thumb />
				</Slider.Track>
			</Slider>
			<div className='mt-2 flex justify-between text-xs tabular-nums text-muted' aria-hidden='true'>
				<span>{referralSteps[0]}</span>
				<span>{numberFormat.format(referralSteps[referralSteps.length - 1])}+</span>
			</div>

			<div className='mt-8 border-t border-border pt-6' aria-live='polite'>
				{isCustom ? (
					<div className='flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between'>
						<div>
							<p className='text-sm text-muted'>At this reach</p>
							<p className='mt-1 text-4xl font-semibold tracking-tight'>Custom terms</p>
							<p className='mt-2 max-w-md text-sm leading-relaxed text-muted'>If you can bring in more than {numberFormat.format(count)} streamers, let&apos;s agree on a commission that fits your reach.</p>
						</div>
						<Link href={contactUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", className: "gap-2 self-start sm:self-auto" })}>
							Reach out
							<IconArrowRight size={18} aria-hidden='true' />
						</Link>
					</div>
				) : (
					<div className='grid gap-6 sm:grid-cols-2'>
						<div>
							<p className='text-sm text-muted'>Per year on monthly Pro</p>
							<p className='mt-1 text-4xl font-semibold tracking-tight tabular-nums'>{yearlyCommission("monthly", count)}</p>
						</div>
						<div>
							<p className='text-sm text-muted'>Per year on yearly Pro</p>
							<p className='mt-1 text-4xl font-semibold tracking-tight tabular-nums'>{yearlyCommission("yearly", count)}</p>
						</div>
						<p className='text-sm text-muted sm:col-span-2'>Every year they stay subscribed. There&apos;s no cap on how many streamers you bring in.</p>
					</div>
				)}
			</div>
		</Card>
	);
}
