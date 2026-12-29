import "server-only";

import { BillingProduct } from "@types";
import { CREEM_GIFT_PRODUCTS, CREEM_PRODUCTS, creemProductSpec, creemSpecForExternalId, EARLY_SUPPORTER_DISCOUNT_MINOR, type BillingCycle, type CreemProductSpec } from "@lib/creemCatalog";
import { findCreemProductByExternalId, isCreemConfigured } from "@/server/creem/client";

export type ResolvedCreemProduct = CreemProductSpec & { productId: string; amount: number; formatted: string };

const CACHE_MS = 10 * 60 * 1000;
let cache: { expiresAt: number; byExternalId: Map<string, ResolvedCreemProduct> } | null = null;

function format(amountMinor: number, currency: string) {
	return new Intl.NumberFormat("en", { style: "currency", currency }).format(amountMinor / 100);
}

async function loadCatalog() {
	if (cache && cache.expiresAt > Date.now()) return cache.byExternalId;
	const byExternalId = new Map<string, ResolvedCreemProduct>();
	await Promise.all(
		CREEM_PRODUCTS.map(async (spec) => {
			const product = await findCreemProductByExternalId(spec.externalId);
			if (!product) return;
			byExternalId.set(spec.externalId, { ...spec, productId: product.id, amount: product.price, currency: "EUR", formatted: format(product.price, product.currency || spec.currency) });
		}),
	);
	cache = { expiresAt: Date.now() + CACHE_MS, byExternalId };
	return byExternalId;
}

export async function resolveCreemProduct(product: BillingProduct, cycle: BillingCycle) {
	const spec = creemProductSpec(product, cycle);
	const resolved = (await loadCatalog()).get(spec.externalId);
	if (!resolved) throw new Error(`Creem product ${spec.externalId} does not exist. Run scripts/creem-products.mjs.`);
	return resolved;
}

/**
 * Prices for display. Falls back to the configured spec so pricing pages never break on a Creem outage.
 * The early supporter price is the standard price minus the permanent migration discount.
 */
export async function resolveCreemDisplayPrices(tier: "standard" | "early_supporter" = "standard"): Promise<Record<BillingCycle, { amount: number; currency: string; formatted: string }>> {
	const resolved = isCreemConfigured() ? await loadCatalog().catch(() => new Map<string, ResolvedCreemProduct>()) : new Map<string, ResolvedCreemProduct>();
	const entry = (cycle: BillingCycle) => {
		const spec = creemProductSpec(BillingProduct.Pro, cycle);
		const product = resolved.get(spec.externalId);
		const amountMinor = (product?.amount ?? spec.price) - (tier === "early_supporter" ? EARLY_SUPPORTER_DISCOUNT_MINOR[cycle] : 0);
		return { amount: amountMinor / 100, currency: spec.currency, formatted: format(amountMinor, spec.currency) };
	};
	return { monthly: entry("monthly"), yearly: entry("yearly") };
}

export type GiftProduct = { months: number; productId: string; formatted: string; regular: string | null; savings: number };
let giftCache: { expiresAt: number; products: GiftProduct[] } | null = null;

/** The gifts that can be bought right now. Empty until their products exist in Creem. */
export async function resolveCreemGifts(): Promise<GiftProduct[]> {
	if (!isCreemConfigured()) return [];
	if (giftCache && giftCache.expiresAt > Date.now()) return giftCache.products;
	const found = await Promise.all(
		CREEM_GIFT_PRODUCTS.map(async (spec) => {
			const product = await findCreemProductByExternalId(spec.externalId);
			return product ? { months: spec.months, productId: product.id, price: product.price, formatted: format(product.price, product.currency || spec.currency), currency: product.currency || spec.currency } : null;
		}),
	);
	const sold = found.filter((product) => product !== null);
	const monthly = sold.find((product) => product.months === 1)?.price;
	const products = sold.map(({ price, currency, ...product }) => {
		const regular = (monthly ?? 0) * product.months;
		const isCheaper = price < regular;
		return { ...product, regular: isCheaper ? format(regular, currency) : null, savings: isCheaper ? Math.floor((1 - price / regular) * 100) : 0 };
	});
	giftCache = { expiresAt: Date.now() + CACHE_MS, products };
	return products;
}

/** Maps a Creem product (ID or external ID) back to our catalog. Unknown products are refused, never guessed. */
export async function resolveCreemProductKey(product: { id: string; externalId?: string | null; billingPeriod?: string | null }) {
	const byExternalId = creemSpecForExternalId(product.externalId);
	if (byExternalId) return byExternalId;
	for (const resolved of (await loadCatalog()).values()) if (resolved.productId === product.id) return resolved;
	return null;
}

export function clearCreemCatalogCacheForTests() {
	cache = null;
	giftCache = null;
}
