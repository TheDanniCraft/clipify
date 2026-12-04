import { BillingProduct } from "@types";

export type BillingCycle = "monthly" | "yearly";
export type CreemPriceTier = "legacy" | "standard";

export type CreemProductSpec = {
	externalId: string;
	product: BillingProduct;
	cycle: BillingCycle;
	tier: CreemPriceTier;
	name: string;
	description: string;
	/** Minor units (cents). */
	price: number;
	currency: "EUR";
	billingPeriod: "every-month" | "every-year";
};

/**
 * Creem products are found by external ID, the way Stripe prices are found by lookup key.
 * Legacy prices are only offered through the migration page; standard prices are used everywhere else.
 */
export const CREEM_PRODUCTS: readonly CreemProductSpec[] = [
	{ externalId: "clipify_pro_monthly", product: BillingProduct.Pro, cycle: "monthly", tier: "standard", name: "Clipify Pro (monthly)", description: "Clipify Pro, billed monthly.", price: 299, currency: "EUR", billingPeriod: "every-month" },
	{ externalId: "clipify_pro_yearly", product: BillingProduct.Pro, cycle: "yearly", tier: "standard", name: "Clipify Pro (yearly)", description: "Clipify Pro, billed yearly.", price: 2999, currency: "EUR", billingPeriod: "every-year" },
	{ externalId: "clipify_pro_monthly_legacy", product: BillingProduct.Pro, cycle: "monthly", tier: "legacy", name: "Clipify Pro (monthly, early supporter)", description: "Clipify Pro at your early supporter price, billed monthly.", price: 200, currency: "EUR", billingPeriod: "every-month" },
	{ externalId: "clipify_pro_yearly_legacy", product: BillingProduct.Pro, cycle: "yearly", tier: "legacy", name: "Clipify Pro (yearly, early supporter)", description: "Clipify Pro at your early supporter price, billed yearly.", price: 2000, currency: "EUR", billingPeriod: "every-year" },
] as const;

export function creemProductSpec(product: BillingProduct, cycle: BillingCycle, tier: CreemPriceTier = "standard") {
	const spec = CREEM_PRODUCTS.find((entry) => entry.product === product && entry.cycle === cycle && entry.tier === tier);
	if (!spec) throw new Error(`Missing Creem product for ${product}:${cycle}:${tier}`);
	return spec;
}

export function creemSpecForExternalId(externalId: string | null | undefined) {
	return externalId ? (CREEM_PRODUCTS.find((entry) => entry.externalId === externalId) ?? null) : null;
}

export function cycleForCreemBillingPeriod(period: string | null | undefined): BillingCycle | null {
	if (period === "every-month") return "monthly";
	if (period === "every-year") return "yearly";
	return null;
}

export function billingIntervalForCycle(cycle: BillingCycle) {
	return cycle === "yearly" ? "year" : "month";
}
