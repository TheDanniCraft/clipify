import { campaignPrice, type Campaign } from "@lib/campaigns";
import { frequencies } from "./pricing-catalog";
import { annualSavingsPercent, FrequencyEnum, type RuntimePricing, type Tier } from "./pricing-types";

export default function TierPrice({ campaign, pricing, selectedFrequency, tier }: { campaign: Campaign | null; pricing: RuntimePricing; selectedFrequency: FrequencyEnum; tier: Tier }) {
	const isPro = typeof tier.price !== "string";
	const promo = isPro ? campaignPrice(campaign, pricing.pro[selectedFrequency], selectedFrequency) : null;
	const yearlyReference = isPro && selectedFrequency === FrequencyEnum.Yearly && annualSavingsPercent(pricing) !== null ? new Intl.NumberFormat("en", { style: "currency", currency: pricing.pro.monthly.currency }).format(pricing.pro.monthly.amount! * 12) : null;
	const previous = promo ? pricing.pro[selectedFrequency].formatted : yearlyReference;
	const suffix = frequencies.find((frequency) => frequency.key === selectedFrequency)?.priceSuffix;
	return (
		<div>
			{previous ? (
				<span className='sr-only'>
					{promo ? "Regular price" : "Twelve monthly payments"}: {previous}.{" "}
				</span>
			) : null}
			<p className='flex flex-wrap items-baseline gap-2 tabular-nums'>
				{previous ? (
					<span aria-hidden='true' className='text-lg text-foreground/75 line-through'>
						{previous}
					</span>
				) : null}
				<span className={`text-4xl font-bold leading-none tracking-tight ${isPro ? "text-danger" : "text-foreground"}`}>{promo ? promo.formatted : isPro ? pricing.pro[selectedFrequency].formatted : (tier.price as string)}</span>
				{isPro ? <span className='text-sm font-medium text-foreground/75'>/{suffix}</span> : null}
			</p>
			{promo?.note ? <p className='mt-1 text-sm text-foreground/75'>{promo.note}</p> : null}
		</div>
	);
}
