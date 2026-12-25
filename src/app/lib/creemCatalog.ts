import { BillingProduct } from "@types";

export type BillingCycle = "monthly" | "yearly";

export type CreemProductSpec = {
	externalId: string;
	product: BillingProduct;
	cycle: BillingCycle;
	name: string;
	description: string;
	/** Minor units (cents). */
	price: number;
	currency: "EUR";
	billingPeriod: "every-month" | "every-year";
};

/**
 * Creem products are found by external ID, the way Stripe prices are found by lookup key.
 * Pro is sold as one monthly and one yearly product. Early supporters moving from Stripe keep their
 * price through a permanent discount code on the same product, not through a separate product.
 */
export const CREEM_PRODUCTS: readonly CreemProductSpec[] = [
	{ externalId: "clipify_pro_monthly", product: BillingProduct.Pro, cycle: "monthly", name: "Clipify Pro (monthly)", description: "Clipify Pro, billed monthly.", price: 299, currency: "EUR", billingPeriod: "every-month" },
	{ externalId: "clipify_pro_yearly", product: BillingProduct.Pro, cycle: "yearly", name: "Clipify Pro (yearly)", description: "Clipify Pro, billed yearly.", price: 2999, currency: "EUR", billingPeriod: "every-year" },
] as const;

/** Fixed, permanent discount per cycle that brings Pro down to the early supporter price (€2.00 or €20.00). */
export const EARLY_SUPPORTER_DISCOUNT_MINOR: Readonly<Record<BillingCycle, number>> = { monthly: 99, yearly: 999 };

/** The discount codes are customer facing and the repository is public, so they live in the environment. */
export const EARLY_SUPPORTER_CODE_ENV: Readonly<Record<BillingCycle, string>> = { monthly: "CREEM_EARLY_SUPPORTER_MONTHLY_CODE", yearly: "CREEM_EARLY_SUPPORTER_YEARLY_CODE" };

export function creemProductSpec(product: BillingProduct, cycle: BillingCycle) {
	const spec = CREEM_PRODUCTS.find((entry) => entry.product === product && entry.cycle === cycle);
	if (!spec) throw new Error(`Missing Creem product for ${product}:${cycle}`);
	return spec;
}

export function earlySupporterPriceMinor(cycle: BillingCycle) {
	return creemProductSpec(BillingProduct.Pro, cycle).price - EARLY_SUPPORTER_DISCOUNT_MINOR[cycle];
}

/** Product and discount for a migration checkout. Early supporters get the standard product plus their discount code. */
export function migrationCheckoutPricing(offer: { legacyPrice: boolean; cycle: BillingCycle }, env: Record<string, string | undefined> = process.env) {
	const externalId = creemProductSpec(BillingProduct.Pro, offer.cycle).externalId;
	if (!offer.legacyPrice) return { externalId, discountCode: undefined };
	const discountCode = env[EARLY_SUPPORTER_CODE_ENV[offer.cycle]]?.trim();
	if (!discountCode) throw new Error(`${EARLY_SUPPORTER_CODE_ENV[offer.cycle]} is not set`);
	return { externalId, discountCode };
}

/** Gifts are paid once and never renew. The buyer gets a gift link, see src/server/gifts.ts. */
export const CREEM_GIFT_PRODUCTS = [
	{ externalId: "clipify_pro_gift_1_month", months: 1, name: "Clipify Pro gift (1 month)", description: "One month of Clipify Pro for someone you like. One-time payment, nothing renews.", price: 299, currency: "EUR" },
	{ externalId: "clipify_pro_gift_3_months", months: 3, name: "Clipify Pro gift (3 months)", description: "Three months of Clipify Pro for someone you like. One-time payment, nothing renews.", price: 749, currency: "EUR" },
	{ externalId: "clipify_pro_gift_12_months", months: 12, name: "Clipify Pro gift (12 months)", description: "Twelve months of Clipify Pro for someone you like. One-time payment, nothing renews.", price: 2999, currency: "EUR" },
] as const;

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
