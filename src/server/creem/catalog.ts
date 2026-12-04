import "server-only";

import { BillingProduct } from "@types";
import { CREEM_PRODUCTS, creemProductSpec, creemSpecForExternalId, type BillingCycle, type CreemPriceTier, type CreemProductSpec } from "@lib/creemCatalog";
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

export async function resolveCreemProduct(product: BillingProduct, cycle: BillingCycle, tier: CreemPriceTier = "standard") {
	const spec = creemProductSpec(product, cycle, tier);
	const resolved = (await loadCatalog()).get(spec.externalId);
	if (!resolved) throw new Error(`Creem product ${spec.externalId} does not exist. Run scripts/creem-products.mjs.`);
	return resolved;
}

/** Prices for display. Falls back to the configured spec so pricing pages never break on a Creem outage. */
export async function resolveCreemDisplayPrices(tier: CreemPriceTier = "standard"): Promise<Record<BillingCycle, { amount: number; currency: string; formatted: string }>> {
	const resolved = isCreemConfigured() ? await loadCatalog().catch(() => new Map<string, ResolvedCreemProduct>()) : new Map<string, ResolvedCreemProduct>();
	const entry = (cycle: BillingCycle) => {
		const spec = creemProductSpec(BillingProduct.Pro, cycle, tier);
		const product = resolved.get(spec.externalId);
		const amountMinor = product?.amount ?? spec.price;
		return { amount: amountMinor / 100, currency: spec.currency, formatted: format(amountMinor, spec.currency) };
	};
	return { monthly: entry("monthly"), yearly: entry("yearly") };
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
}
