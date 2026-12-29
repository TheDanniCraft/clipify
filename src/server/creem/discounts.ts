import "server-only";

import { BillingProduct } from "@types";
import type { CampaignDiscount } from "@lib/campaigns";
import type { BillingCycle } from "@lib/creemCatalog";
import { resolveCreemProduct } from "@/server/creem/catalog";
import { getCreem, isCreemConfigured } from "@/server/creem/client";

type CycleDiscounts = Record<BillingCycle, CampaignDiscount | null>;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { expiresAt: number; discounts: CycleDiscounts | null }>();

async function load(code: string): Promise<CycleDiscounts | null> {
	const discount = await getCreem().discounts.get({ discountCode: code });
	const isUsedUp = Boolean(discount.maxRedemptions && (discount.redeemCount ?? 0) >= discount.maxRedemptions);
	if (discount.status !== "active" || isUsedUp || (discount.expiryDate && discount.expiryDate <= new Date())) return null;
	const isPercentage = discount.type === "percentage";
	if (isPercentage ? !discount.percentage : !discount.amount) return null;
	const reduction: CampaignDiscount = {
		percent: isPercentage ? discount.percentage! : null,
		amount: isPercentage ? 0 : discount.amount!,
		months: discount.duration === "forever" ? null : discount.duration === "repeating" ? (discount.durationInMonths ?? 1) : 1,
	};
	const forCycle = async (cycle: BillingCycle) => {
		if (!discount.appliesToProducts?.length) return reduction;
		return discount.appliesToProducts.includes((await resolveCreemProduct(BillingProduct.Pro, cycle)).productId) ? reduction : null;
	};
	const [monthly, yearly] = await Promise.all([forCycle("monthly"), forCycle("yearly")]);
	return monthly || yearly ? { monthly, yearly } : null;
}

/** What a coupon really takes off, asked from Creem. Pages show the normal price when Creem can't say. */
export async function resolveCouponDiscount(code: string, now = Date.now()): Promise<CycleDiscounts | null> {
	if (!isCreemConfigured()) return null;
	const cached = cache.get(code);
	if (cached && cached.expiresAt > now) return cached.discounts;
	const discounts = await load(code).catch((error: unknown) => {
		console.warn("[campaigns] coupon not readable", { code, error: error instanceof Error ? error.message : String(error) });
		return null;
	});
	cache.set(code, { expiresAt: now + (discounts ? CACHE_MS : 60_000), discounts });
	return discounts;
}

export function clearCouponCacheForTests() {
	cache.clear();
}
