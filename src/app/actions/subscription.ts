/* istanbul ignore file */
"use server";

import Stripe from "stripe";
import { getUpgradeCopy } from "@lib/upgradeCopy";
import { recordProductOutcome } from "@/server/product-outcomes";
import { BillingProduct, NumokStripeMetadata } from "@types";
import { resolveBillingCatalog, resolveBillingPrice, resolveBillingProductForPrice } from "@/server/billingCatalog";
import { getStripe as getServerStripe } from "@/server/stripe";
import { getBaseUrl } from "@actions/utils";
import { cookies } from "next/headers";
import { validateAuth } from "@actions/auth";
import { db } from "@/db/client";
import { auditEventsTable, billingSubscriptionItemsTable, billingSubscriptionsTable, overlaysTable, usersTable } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { getActiveCampaignOffer } from "@lib/campaignOffers";
import { tryRateLimit } from "@actions/rateLimit";
import { resolveUserEntitlements } from "@lib/entitlements";
import { EntitlementGrantSource } from "@types";
import { isProductOwnedByEntitlement } from "@lib/billingOwnership";
import { findOverdueProSubscription } from "@lib/overdueSubscription";
import { isBillingOverdue } from "@lib/billingNotice";
import type { DeletionChoice } from "@/server/account-lifecycle/service";
import { ACCOUNT_DATA_EXPORT_TTL_MS, createAccountDataExportToken } from "@/auth/account-data-export-token";
import { sendAccountDataExport } from "@/auth/transactional-mail";
import { withSensitiveActionResult } from "@/auth/recent-auth";

export type BillingCycle = "monthly" | "yearly";
export type PaywallSource = "pricing_page" | "upgrade_modal" | "paywall_banner" | "billing_trial";

function usesE2EBillingAdapter() {
	return process.env.APP_ENV === "test" && process.env.E2E_TEST_MODE === "true";
}

export type BillingProductOption = {
	key: BillingProduct;
	label: string;
	description: string;
	category: "plan" | "addon";
	owned: boolean;
	required: boolean;
	selectable: boolean;
	prices: Record<BillingCycle, { amount: number | null; currency: string; formatted: string }>;
};

export type BillingOverview = {
	status: string;
	currentPeriodEnd: string | null;
	cancelAtPeriodEnd: boolean;
	products: Array<{
		key: BillingProduct;
		label: string;
		active: boolean;
		billingInterval: BillingCycle | null;
		unitAmount: number | null;
		currency: string;
		currentPeriodEnd: string | null;
		cancelAtPeriodEnd: boolean;
		source: "billing" | "grant";
		grantSource: EntitlementGrantSource | null;
	}>;
	canManageInApp: boolean;
	paymentOverdue: boolean;
	trialRetention?: { playedClips: boolean; customizedOverlay: boolean };
};

const BILLING_PRODUCT_INFO: Record<BillingProduct, { label: string; description: string; category: "plan" | "addon" }> = {
	[BillingProduct.Pro]: { label: "Pro", description: "Unlock multiple overlays, unlimited playlists, advanced filters, and Pro features.", category: "plan" },
};

export async function getPlans() {
	const catalog = await resolveBillingCatalog();
	return { monthly: catalog[BillingProduct.Pro].monthly.priceId, yearly: catalog[BillingProduct.Pro].yearly.priceId };
}

export async function getStripe() {
	return getServerStripe();
}

export async function requestAccountDeletion(choice: DeletionChoice) {
	if (choice !== "paid_through" && choice !== "immediate") throw new Error("INVALID_DELETION_CHOICE");
	const { requestDatabaseAccountDeletion } = await import("@/server/account-lifecycle/database");
	return withSensitiveActionResult(() =>
		requestDatabaseAccountDeletion({
			choice,
			mutateBilling: async (subscription, selectedChoice) => {
				if (usesE2EBillingAdapter()) return;
				const stripe = getServerStripe();
				if (selectedChoice === "paid_through") {
					await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true });
					return;
				}
				await stripe.subscriptions.cancel(subscription.id);
			},
		}),
	);
}

export async function recoverAccountDeletion(requestId: string) {
	if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new Error("INVALID_DELETION_REQUEST");
	const { recoverDatabaseAccountDeletion } = await import("@/server/account-lifecycle/database");
	return withSensitiveActionResult(() => recoverDatabaseAccountDeletion({ requestId }));
}

export async function getAccountDeletionOverview() {
	const { getDatabaseAccountDeletionOverview } = await import("@/server/account-lifecycle/database");
	return getDatabaseAccountDeletionOverview();
}

export async function requestAccountDataExport() {
	return withSensitiveActionResult(async () => {
		const { prepareDatabaseAccountDataExport } = await import("@/server/account-lifecycle/database");
		const identity = await prepareDatabaseAccountDataExport();
		// The download link goes by email, so it needs an address this person has confirmed.
		if (!identity.email) throw new Error("EMAIL_CONFIRMATION_REQUIRED");
		const email = identity.email;
		const limit = await tryRateLimit({ key: "account-data-export", points: 3, duration: 24 * 60 * 60, identifier: identity.authUserId });
		if (!limit.success) throw new Error("EXPORT_RATE_LIMITED");
		const now = new Date();
		const expiresAt = new Date(now.getTime() + ACCOUNT_DATA_EXPORT_TTL_MS);
		const token = createAccountDataExportToken({ authUserId: identity.authUserId, creatorId: identity.creatorId, organizationId: identity.organizationId, now });
		const downloadUrl = new URL(`/api/account/export?token=${encodeURIComponent(token)}`, await getBaseUrl()).toString();
		if (!usesE2EBillingAdapter()) await sendAccountDataExport({ email, downloadUrl, expiresAt });
		return { email, expiresAt: expiresAt.toISOString() };
	});
}

export async function getBillingProductOptions(primaryProduct: BillingProduct) {
	const authUser = await getAuthorizedUser();
	const entitlements = await resolveUserEntitlements(authUser);
	const catalog = await resolveBillingCatalog();
	let preferredBillingCycle: BillingCycle | null = null;
	if (authUser.stripeCustomerId) {
		const stripe = getServerStripe();
		const subscriptions = await stripe.subscriptions.list({ customer: authUser.stripeCustomerId, status: "all", limit: 100 });
		for (const subscription of subscriptions.data) {
			if (!["active", "trialing", "past_due", "unpaid"].includes(subscription.status)) continue;
			const mappedItems = await Promise.all(subscription.items.data.map(async (item) => ({ item, product: await resolveBillingProductForPrice(item.price, stripe) })));
			const proItem = mappedItems.find((entry) => entry.product === BillingProduct.Pro)?.item;
			if (proItem?.price.recurring?.interval === "month") {
				preferredBillingCycle = "monthly";
				break;
			}
			if (proItem?.price.recurring?.interval === "year") preferredBillingCycle = "yearly";
		}
	}
	const products = Object.values(BillingProduct);
	const options = await Promise.all(
		products.map(async (product) => {
			const prices = await Promise.all(
				(["monthly", "yearly"] as BillingCycle[]).map(async (cycle) => {
					const price = catalog[product]?.[cycle];
					return price ? { amount: price.amount, currency: price.currency, formatted: price.formatted } : { amount: null, currency: "EUR", formatted: "Unavailable" };
				}),
			);
			const ownedBySubscription = await checkIfSubscriptionExists(product);
			const ownedByEntitlement = isProductOwnedByEntitlement(product, entitlements);
			const owned = ownedBySubscription || ownedByEntitlement;
			return {
				key: product,
				...BILLING_PRODUCT_INFO[product],
				owned,
				required: product === primaryProduct && !owned,
				selectable: !owned && product !== primaryProduct,
				prices: { monthly: prices[0], yearly: prices[1] },
			};
		}),
	);
	return { primaryProduct, userId: authUser.id, preferredBillingCycle, options } satisfies { primaryProduct: BillingProduct; userId: string; preferredBillingCycle: BillingCycle | null; options: BillingProductOption[] };
}

export async function getBillingOverview(): Promise<BillingOverview> {
	const authUser = await getAuthorizedUser();
	const rows = await db.select({ subscription: billingSubscriptionsTable, item: billingSubscriptionItemsTable }).from(billingSubscriptionsTable).leftJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id)).where(eq(billingSubscriptionsTable.userId, authUser.id)).execute();
	const activeRows = rows.filter(({ subscription, item }) => item?.productKey === BillingProduct.Pro && ["active", "trialing", "past_due", "unpaid"].includes(subscription.status));
	const subscription = activeRows[0]?.subscription;
	const products: BillingOverview["products"] = activeRows.flatMap(({ item, subscription: rowSubscription }) =>
		item ? [{ key: item.productKey, label: BILLING_PRODUCT_INFO[item.productKey]?.label ?? item.productKey, active: true, billingInterval: item.billingInterval === "year" ? ("yearly" as const) : ("monthly" as const), unitAmount: item.unitAmount, currency: item.currency.toUpperCase(), currentPeriodEnd: rowSubscription.currentPeriodEnd?.toISOString() ?? null, cancelAtPeriodEnd: Boolean(rowSubscription.cancelAtPeriodEnd), source: "billing" as const, grantSource: null }] : [],
	);
	const entitlements = await resolveUserEntitlements(authUser);
	if (entitlements.proAccess && !products.some((product) => product.key === BillingProduct.Pro)) {
		products.push({ key: BillingProduct.Pro, label: BILLING_PRODUCT_INFO[BillingProduct.Pro].label, active: true, billingInterval: null, unitAmount: null, currency: "EUR", currentPeriodEnd: entitlements.trialEndsAt ? new Date(entitlements.trialEndsAt).toISOString() : null, cancelAtPeriodEnd: false, source: "grant", grantSource: entitlements.grantSource ?? null });
	}
	const trialRetention = !subscription && entitlements.reverseTrialActive ? await getTrialRetentionContext(authUser.id).catch(() => undefined) : undefined;
	return {
		trialRetention,
		status: subscription?.status ?? (entitlements.proAccess ? "active" : "inactive"),
		currentPeriodEnd: subscription?.currentPeriodEnd?.toISOString() ?? null,
		cancelAtPeriodEnd: Boolean(subscription?.cancelAtPeriodEnd),
		products,
		canManageInApp: Boolean(authUser.stripeCustomerId),
		paymentOverdue: Boolean(!authUser.adminView?.active && authUser.stripeCustomerId && activeRows.some(({ subscription }) => subscription.stripeCustomerId === authUser.stripeCustomerId && isBillingOverdue(subscription.status))),
	};
}

async function getTrialRetentionContext(creatorId: string) {
	const [playback, styledOverlay] = await Promise.all([
		db
			.select({ id: auditEventsTable.id })
			.from(auditEventsTable)
			.where(and(eq(auditEventsTable.targetId, creatorId), eq(auditEventsTable.action, "product:first_playback")))
			.limit(1),
		db
			.select({ id: overlaysTable.id })
			.from(overlaysTable)
			.where(
				and(
					eq(overlaysTable.ownerId, creatorId),
					sql`(
			${overlaysTable.themeFontFamily} <> 'inherit' OR
			${overlaysTable.themeTextColor} <> '#FFFFFF' OR
			${overlaysTable.themeAccentColor} <> '#7C3AED' OR
			${overlaysTable.themeBackgroundColor} <> 'rgba(10,10,10,0.65)' OR
			${overlaysTable.effectScanlines} OR ${overlaysTable.effectStatic} OR ${overlaysTable.effectCrt}
		)`,
				),
			)
			.limit(1),
	]);
	return { playedClips: playback.length > 0, customizedOverlay: styledOverlay.length > 0 };
}

export async function scheduleProductCancellation(product: BillingProduct, cancel: boolean) {
	const authUser = await getAuthorizedUser();
	const rows = await db.select({ subscription: billingSubscriptionsTable, item: billingSubscriptionItemsTable }).from(billingSubscriptionsTable).innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id)).where(eq(billingSubscriptionsTable.userId, authUser.id)).execute();
	const match = rows.find(({ item, subscription }) => item.productKey === product && ["active", "trialing", "past_due", "unpaid"].includes(subscription.status));
	if (!match) return { success: false, error: "Subscription product not found", code: "NOT_FOUND" as const };
	if (rows.some(({ subscription }) => subscription.id === match.subscription.id && rows.filter((row) => row.subscription.id === subscription.id).length > 1)) return { success: false, error: "This product is bundled with another product. Manage it in the billing portal.", code: "BUNDLED_SUBSCRIPTION" as const };
	if (usesE2EBillingAdapter()) {
		await db.update(billingSubscriptionsTable).set({ cancelAtPeriodEnd: cancel, updatedAt: new Date() }).where(eq(billingSubscriptionsTable.id, match.subscription.id));
	} else {
		const stripe = getServerStripe();
		await stripe.subscriptions.update(match.subscription.id, { cancel_at_period_end: cancel });
	}
	return { success: true };
}

async function getAuthorizedUser() {
	const authUser = await validateAuth(false);
	/* istanbul ignore next */
	if (!authUser) {
		/* istanbul ignore next */
		throw new Error("Unauthorized");
	}
	return authUser;
}

export async function checkIfSubscriptionExists(productKey?: BillingProduct) {
	const authUser = await getAuthorizedUser();
	if (!authUser.stripeCustomerId) {
		return false;
	}

	const stripe = getServerStripe();

	const subscriptions = await stripe.subscriptions.list({
		customer: authUser.stripeCustomerId,
		status: "all",
		limit: 100,
	});

	const blockingStatuses: Stripe.Subscription.Status[] = ["active", "trialing", "past_due", "unpaid"];
	for (const subscription of subscriptions.data) {
		if (!blockingStatuses.includes(subscription.status)) continue;
		if (!productKey) return true;
		const products = await Promise.all((subscription.items?.data ?? []).map((item) => resolveBillingProductForPrice(item.price, stripe)));
		if (products.includes(productKey)) return true;
	}
	return false;
}

async function persistStripeCustomerId(userId: string, customerId: string) {
	const result = await db
		.update(usersTable)
		.set({
			stripeCustomerId: customerId,
			updatedAt: new Date(),
		})
		.where(eq(usersTable.id, userId))
		.returning({ id: usersTable.id })
		.execute();
	return result.length > 0;
}

export async function generateCheckout(productKeys: BillingProduct[] | Array<{ product: BillingProduct; billingCycle: BillingCycle }>, billingCycle: BillingCycle = "yearly", returnUrl?: string, numokMetadata?: NumokStripeMetadata, source?: PaywallSource, checkoutOptions?: { idempotencyKey?: string; successUrl?: string; cancelUrl?: string; analyticsFeature?: string }) {
	if (!productKeys.length || productKeys.some((entry) => (typeof entry === "string" ? entry : entry.product) !== BillingProduct.Pro)) return { success: false as const, code: "INVALID_PRODUCT" as const, error: "Choose a supported plan." };
	const authUser = await getAuthorizedUser();
	// Receipts and billing notices go to this address, so it has to be confirmed first.
	if (authUser.emailUnconfirmed) return { success: false as const, code: "EMAIL_CONFIRMATION_REQUIRED" as const, error: "Confirm your email first. We'll send your receipts there." };
	const selectedProducts = Array.from(new Map(productKeys.map((entry) => (typeof entry === "string" ? [entry, { product: entry, billingCycle }] : [`${entry.product}:${entry.billingCycle}`, entry]))).values());
	if (selectedProducts.length === 0) throw new Error("Select at least one product");
	const limit = await tryRateLimit({ key: "billing-checkout", points: 5, duration: 300, identifier: authUser.id });
	if (!limit.success) throw new Error("RATE_LIMITED: Please wait before starting another checkout");
	const entitlements = await resolveUserEntitlements(authUser);
	const ownership = await Promise.all(selectedProducts.map(async (entry) => ({ ...entry, owned: (await checkIfSubscriptionExists(entry.product)) || isProductOwnedByEntitlement(entry.product, entitlements) })));
	const checkoutProducts = ownership.filter((entry) => !entry.owned);
	const productsToBuy = checkoutProducts.map((entry) => entry.product);
	const checkoutCycles = Array.from(new Set(checkoutProducts.map((entry) => entry.billingCycle)));
	const checkoutCycle = checkoutCycles.length === 1 ? checkoutCycles[0] : "mixed";
	if (productsToBuy.length === 0) throw new Error("You already own every selected product");
	const cookieStore = await cookies();
	const selectedPrices = await Promise.all(checkoutProducts.map(async (entry) => (await resolveBillingPrice(entry.product, entry.billingCycle)).priceId));

	const stripe = getServerStripe();
	const baseUrl = await getBaseUrl();
	const defaultReturnUrl = new URL("/dashboard/settings", baseUrl).toString();
	const safeReturnUrl = (value?: string) => {
		if (!value) return defaultReturnUrl;
		try {
			const resolved = new URL(value, baseUrl);
			return resolved.origin === baseUrl.origin ? resolved.toString() : defaultReturnUrl;
		} catch {
			return defaultReturnUrl;
		}
	};
	const cancelUrl = new URL(safeReturnUrl(checkoutOptions?.cancelUrl ?? returnUrl));
	cancelUrl.searchParams.set("checkout", "cancelled");
	let stripeCustomerId = authUser.stripeCustomerId ?? null;

	if (!stripeCustomerId) {
		const customer = await stripe.customers.create({
			email: authUser.email,
			metadata: {
				userId: authUser.id,
				/* istanbul ignore next */
				source: source ?? "upgrade_modal",
			},
		});
		stripeCustomerId = customer.id;
		const persisted = await persistStripeCustomerId(authUser.id, customer.id);
		/* istanbul ignore next */
		if (!persisted) {
			/* istanbul ignore next */
			throw new Error("Failed to persist Stripe customer ID");
		}
		/* istanbul ignore next */
		console.info("[entitlements] stripe_customer_created_on_intent", { userId: authUser.id, customerId: customer.id, source: source ?? "upgrade_modal" });
	}

	const rawCode = cookieStore.get("offer")?.value;
	const campaignOffer = productsToBuy.length === 1 && productsToBuy[0] === BillingProduct.Pro ? await getActiveCampaignOffer() : null;
	const normalizedCookieCode = rawCode?.trim().toUpperCase();
	const normalizedCampaignCode = campaignOffer?.offerCode?.trim().toUpperCase();
	const offerCode = normalizedCookieCode || (campaignOffer?.autoApplyAtCheckout ? normalizedCampaignCode : undefined);
	let promo: Stripe.PromotionCode | null = null;
	if (offerCode && /^[A-Za-z0-9]+$/.test(offerCode)) {
		const promoList = await stripe.promotionCodes.list({
			code: offerCode,
			limit: 1,
		});
		/* istanbul ignore next */
		promo = promoList.data.length ? promoList.data[0] : null;
	}

	let analyticsFeature: string | undefined;
	if (checkoutOptions?.analyticsFeature && (checkoutOptions.analyticsFeature === "plan" || getUpgradeCopy(checkoutOptions.analyticsFeature))) {
		try {
			const { getVerifiedSessionPrincipal } = await import("@/auth/session-principal");
			const { readAnalyticsConsent } = await import("@/server/analytics-consent");
			const actor = await getVerifiedSessionPrincipal();
			if (actor && (await readAnalyticsConsent(actor.authUserId))) analyticsFeature = checkoutOptions.analyticsFeature;
		} catch {
			/* Optional attribution cannot prevent checkout. */
		}
	}
	const baseSessionParams: Stripe.Checkout.SessionCreateParams = {
		line_items: selectedPrices.map((price) => ({ price, quantity: 1 })),
		client_reference_id: authUser.id,
		mode: "subscription",
		subscription_data: { metadata: { userId: authUser.id, products: productsToBuy.join(","), ...(analyticsFeature ? { analyticsFeature } : {}) } },
		success_url: safeReturnUrl(checkoutOptions?.successUrl),
		cancel_url: cancelUrl.toString(),
		customer: stripeCustomerId,
		metadata: {
			userId: authUser.id,
			source: source ?? "upgrade_modal",
			billingCycle: checkoutCycle,
			products: productsToBuy.join(","),
			billingCycles: checkoutProducts.map((entry) => `${entry.product}:${entry.billingCycle}`).join(","),
			campaignSlug: campaignOffer?.slug ?? "",
			offerCode: offerCode ?? "",
			...numokMetadata,
			...(analyticsFeature ? { analyticsFeature } : {}),
		},
		tax_id_collection: {
			enabled: true,
		},
		customer_update: { name: "auto", address: "auto" },
	};

	const createSession = async (usePromo: boolean) => {
		const params: Stripe.Checkout.SessionCreateParams = {
			...baseSessionParams,
			...(usePromo && promo ? { discounts: [{ promotion_code: promo.id }] } : { allow_promotion_codes: true }),
		};
		const idempotencyKey = checkoutOptions?.idempotencyKey ? `${checkoutOptions.idempotencyKey}:${usePromo && promo ? "promo" : "standard"}` : undefined;
		return idempotencyKey ? stripe.checkout.sessions.create(params, { idempotencyKey }) : stripe.checkout.sessions.create(params);
	};

	let session: Stripe.Checkout.Session;
	try {
		session = await createSession(true);
	} catch (error) {
		const err = error as Stripe.StripeRawError;
		/* istanbul ignore next */
		const msg = err?.message || "";
		/* istanbul ignore next */
		const code = err?.code || "";
		/* istanbul ignore next */
		const promoNotRedeemable = code === "promotion_code_not_redeemable" || msg.includes("promotion code cannot be redeemed");

		/* istanbul ignore next */
		if (promo && promoNotRedeemable) {
			session = await createSession(false);
		} else {
			/* istanbul ignore next */
			throw error;
		}
	}

	await recordProductOutcome({ outcome: "checkout_created", creatorId: authUser.id, key: session.id, metadata: { cycle: checkoutCycle, source: source ?? "upgrade_modal", ...(analyticsFeature ? { feature: analyticsFeature } : {}) } });
	return session.url;
}

export async function generatePaymentLink(billingCycle: BillingCycle, returnUrl?: string, numokMetadata?: NumokStripeMetadata, source?: PaywallSource) {
	return generateCheckout([BillingProduct.Pro], billingCycle, returnUrl, numokMetadata, source);
}

export async function getPortalLink() {
	const authUser = await getAuthorizedUser();
	if (!authUser.stripeCustomerId) {
		throw new Error("User does not have a Stripe customer ID");
	}

	const stripe = getServerStripe();
	const baseUrl = await getBaseUrl();

	const session = await stripe.billingPortal.sessions.create({
		customer: authUser.stripeCustomerId,
		return_url: new URL("/dashboard/settings", baseUrl).toString(),
	});

	return session.url;
}

export async function getPaymentRecoveryLink(): Promise<{ url: string } | { error: "not_due" | "unavailable" }> {
	const user = await validateAuth(true);
	if (!user || user.adminView?.active || !user.stripeCustomerId) return { error: "not_due" };
	const customer = user.stripeCustomerId;
	const overdue = await findOverdueProSubscription(user.id, customer);
	if (!overdue) return { error: "not_due" };

	try {
		const stripe = getServerStripe();
		const subscription = await stripe.subscriptions.retrieve(overdue.id, { expand: ["latest_invoice"] });
		const subscriptionCustomer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
		if (subscriptionCustomer !== customer || !isBillingOverdue(subscription.status)) return { error: "not_due" };

		const invoice = subscription.latest_invoice;
		if (invoice && typeof invoice !== "string" && invoice.status === "open" && invoice.amount_remaining > 0 && invoice.hosted_invoice_url) {
			const invoiceCustomer = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
			if (invoiceCustomer === customer) return { url: invoice.hosted_invoice_url };
		}

		const portal = await stripe.billingPortal.sessions.create({
			customer,
			return_url: new URL("/dashboard/settings?tab=billing", await getBaseUrl()).toString(),
		});
		return { url: portal.url };
	} catch {
		return { error: "unavailable" };
	}
}
