import "server-only";

import { Creem } from "creem";
import type { CheckoutEntity, ProductEntity, SubscriptionEntity } from "creem/models/components";

/**
 * The only module that talks to the Creem SDK. SDK 2.x takes one request object per method and
 * names the subscription ID differently per method, so callers use these helpers instead.
 */
let client: Creem | null = null;

export function isCreemConfigured() {
	return Boolean(process.env.CREEM_API_KEY);
}

export function creemServer(apiKey = process.env.CREEM_API_KEY ?? ""): "test" | "prod" {
	const explicit = process.env.CREEM_SERVER;
	if (explicit === "test" || explicit === "prod") return explicit;
	return apiKey.startsWith("creem_test_") ? "test" : "prod";
}

export function getCreem() {
	if (!client) {
		const apiKey = process.env.CREEM_API_KEY;
		if (!apiKey) throw new Error("CREEM_API_KEY is not configured");
		client = new Creem({ apiKey, server: creemServer(apiKey), timeoutMs: 10_000 });
	}
	return client;
}

export function resetCreemClientForTests() {
	client = null;
}

export type CreemCheckoutInput = {
	productId: string;
	requestId: string;
	email: string;
	successUrl: string;
	metadata: Record<string, string>;
	trialPeriodDays?: number;
	discountCode?: string;
	affiliateCode?: string;
};

export async function createCreemCheckout(input: CreemCheckoutInput): Promise<CheckoutEntity> {
	return getCreem().checkouts.create({
		productId: input.productId,
		requestId: input.requestId,
		customer: { email: input.email },
		successUrl: input.successUrl,
		metadata: input.metadata,
		...(input.trialPeriodDays ? { trialPeriodDays: input.trialPeriodDays } : {}),
		...(input.discountCode ? { discountCode: input.discountCode } : {}),
		...(input.affiliateCode ? { affiliateCode: input.affiliateCode } : {}),
	});
}

export async function getCreemSubscription(subscriptionId: string): Promise<SubscriptionEntity> {
	return getCreem().subscriptions.get({ subscriptionId });
}

export async function cancelCreemSubscription(subscriptionId: string, mode: "immediate" | "scheduled") {
	return getCreem().subscriptions.cancel({ id: subscriptionId, cancelSubscriptionRequestEntity: { mode, ...(mode === "scheduled" ? { onExecute: "cancel" as const } : {}) } });
}

/** Turns renewal back on for a subscription that is set to cancel. */
export async function resumeCreemSubscription(subscriptionId: string) {
	return getCreem().subscriptions.resume({ id: subscriptionId });
}

export async function getCreemPortalLink(customerId: string) {
	const links = await getCreem().customers.generateBillingLinks({ customerId });
	return links.customerPortalLink;
}

export async function findCreemProductByExternalId(externalId: string): Promise<ProductEntity | null> {
	const pages = await getCreem().products.search({ externalId, pageSize: 10 });
	for await (const page of pages) {
		const match = page.result.items.find((product) => product.externalId === externalId && product.status !== "archived");
		if (match) return match;
	}
	return null;
}

export function creemId(value: string | { id: string } | null | undefined) {
	if (typeof value === "string") return value;
	return value?.id ?? null;
}
