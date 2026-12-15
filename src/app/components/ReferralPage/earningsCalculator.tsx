"use client";

import { useState } from "react";
import { Card, Label, Link, Slider } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowRight } from "@tabler/icons-react";
import { BillingProduct } from "@types";
import { creemProductSpec } from "@lib/creemCatalog";
import { referralProgram } from "@lib/referralProgram";

/** Subscriber counts on the slider. One stop past the last count stands for a reach that gets custom terms. */
export const referralSteps = [10, 25, 50, 100, 250, 500, 1000] as const;
const customStep = referralSteps.length;
const largestCount = referralSteps[referralSteps.length - 1];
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
	const count = isCustom ? largestCount : referralSteps[step];

	return (
		<Card className='p-6 shadow-2xl shadow-accent/10 sm:p-8'>
			<div aria-hidden='true'>
				<p className='text-sm text-muted'>Streamers you bring to Pro</p>
				<p className='mt-1 text-5xl font-semibold tracking-tight tabular-nums'>{isCustom ? `${numberFormat.format(largestCount)}+` : numberFormat.format(count)}</p>
			</div>
			<Slider className='mt-6' minValue={0} maxValue={customStep} step={1} value={step} onChange={(value) => setStep(Array.isArray(value) ? value[0] : value)}>
				<Label className='sr-only'>Streamers you bring to Pro</Label>
				<Slider.Output className='sr-only'>{isCustom ? `More than ${numberFormat.format(largestCount)}` : numberFormat.format(count)}</Slider.Output>
				<Slider.Track>
					<Slider.Fill />
					<Slider.Thumb />
				</Slider.Track>
			</Slider>
			<div className='mt-2 flex justify-between text-xs tabular-nums text-muted' aria-hidden='true'>
				<span>{referralSteps[0]}</span>
				<span>{numberFormat.format(largestCount)}+</span>
			</div>

			<div className='mt-8 rounded-2xl bg-accent/10 p-5 sm:p-6' aria-live='polite'>
				{isCustom ? (
					<>
						<p className='text-sm text-accent dark:text-violet-300'>At this reach</p>
						<p className='mt-1 text-4xl font-semibold tracking-tight sm:text-5xl'>Custom terms</p>
						<p className='mt-3 text-sm leading-relaxed text-muted'>Bringing in more than {numberFormat.format(largestCount)} streamers? Let&apos;s agree on a commission that fits your reach.</p>
						<Link href={contactUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", className: "mt-5 gap-2" })}>
							Reach out
							<IconArrowRight size={18} aria-hidden='true' />
						</Link>
					</>
				) : (
					<>
						<p className='text-sm text-accent dark:text-violet-300'>You could earn</p>
						<p className='mt-1 flex items-baseline gap-2'>
							<span className='text-5xl font-semibold tracking-tight tabular-nums sm:text-6xl'>{yearlyCommission("monthly", count)}</span>
							<span className='text-lg text-muted'>/ year</span>
						</p>
						<p className='mt-3 text-sm leading-relaxed text-muted'>With everyone on monthly Pro, every year they stay. On yearly Pro it&apos;s {yearlyCommission("yearly", count)}.</p>
					</>
				)}
			</div>
		</Card>
	);
}
