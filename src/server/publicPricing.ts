import "server-only";

import { BillingProduct } from "@types";
import { FrequencyEnum, type RuntimePricing } from "@components/Pricing/pricing-types";
import { resolveBillingCatalog } from "@/server/billingCatalog";
import { getMigrationSettings, isCreemCheckoutEnabled } from "@/server/billing-migration/settings";
import { resolveCreemDisplayPrices } from "@/server/creem/catalog";

async function creemRolloutPercent() {
	try {
		return (await getMigrationSettings()).creemRolloutPercent;
	} catch (error) {
		console.error("[billing] Failed to read the Creem rollout for public prices", error);
		return 100;
	}
}

/**
 * Prices for visitors who have no subscription yet. They must match the checkout a new customer reaches:
 * Creem once its rollout covers everyone, Stripe before that. If the rollout can't be read, public pages
 * still load and show the Creem price, because that checkout is switched on.
 */
export async function resolvePublicPricing(): Promise<RuntimePricing> {
	const onCreem = isCreemCheckoutEnabled() && (await creemRolloutPercent()) >= 100;
	const pro = onCreem ? await resolveCreemDisplayPrices() : (await resolveBillingCatalog())[BillingProduct.Pro];
	return { pro: { [FrequencyEnum.Monthly]: pro.monthly, [FrequencyEnum.Yearly]: pro.yearly } };
}
