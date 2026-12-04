import "server-only";

import type Stripe from "stripe";
import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db/client";
import { billingSubscriptionItemsTable, billingSubscriptionsTable } from "@/db/schema";
import { getStripe } from "@/server/stripe";
import { ENTITLED_STRIPE_STATUSES, type StripeSubscriptionState } from "@lib/billingMigration";
import { BillingProduct } from "@types";

export function usesE2EBillingAdapter() {
	return process.env.APP_ENV === "test" && process.env.E2E_TEST_MODE === "true";
}

/** The user's entitled Stripe Pro subscription as we last stored it. */
export async function findStoredStripeSubscription(userId: string) {
	const [row] = await db
		.select({ subscription: billingSubscriptionsTable, item: billingSubscriptionItemsTable })
		.from(billingSubscriptionsTable)
		.innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id))
		.where(and(eq(billingSubscriptionsTable.userId, userId), eq(billingSubscriptionsTable.provider, "stripe"), eq(billingSubscriptionItemsTable.productKey, BillingProduct.Pro), inArray(billingSubscriptionsTable.status, ENTITLED_STRIPE_STATUSES)))
		.orderBy(desc(billingSubscriptionsTable.currentPeriodEnd))
		.limit(1);
	return row ?? null;
}

function stateFromStripe(subscription: Stripe.Subscription): StripeSubscriptionState {
	const item = subscription.items.data[0];
	const end = item?.current_period_end;
	return {
		id: subscription.id,
		status: subscription.status,
		cancelAtPeriodEnd: subscription.cancel_at_period_end || Boolean(subscription.cancel_at),
		currentPeriodEnd: typeof end === "number" ? new Date(end * 1000) : null,
		cycle: item?.price.recurring?.interval === "year" ? "yearly" : "monthly",
		hasDiscount: (subscription.discounts?.length ?? 0) > 0,
	};
}

/** Reads the subscription from Stripe itself, so decisions never rest on a stale webhook copy. */
export async function readLiveStripeState(subscriptionId: string): Promise<StripeSubscriptionState> {
	return stateFromStripe(await getStripe().subscriptions.retrieve(subscriptionId));
}

export async function currentStripeState(userId: string): Promise<StripeSubscriptionState | null> {
	const stored = await findStoredStripeSubscription(userId);
	if (!stored) return null;
	if (usesE2EBillingAdapter()) {
		return { id: stored.subscription.id, status: stored.subscription.status, cancelAtPeriodEnd: stored.subscription.cancelAtPeriodEnd, currentPeriodEnd: stored.subscription.currentPeriodEnd, cycle: stored.item.billingInterval === "year" ? "yearly" : "monthly", hasDiscount: false };
	}
	return readLiveStripeState(stored.subscription.id);
}

/** Applies the migration's Stripe action. Tagging the subscription lets the Stripe webhook skip the generic cancellation emails. */
export async function applyStripeAction(subscriptionId: string, action: "cancel_at_period_end" | "cancel_now", migrationId: string) {
	if (usesE2EBillingAdapter()) {
		const now = new Date();
		await db
			.update(billingSubscriptionsTable)
			.set(action === "cancel_now" ? { status: "canceled", canceledAt: now, updatedAt: now } : { cancelAtPeriodEnd: true, updatedAt: now })
			.where(eq(billingSubscriptionsTable.id, subscriptionId));
		return;
	}
	const stripe = getStripe();
	// One write per action keeps the Creem webhook inside its 15 second budget.
	if (action === "cancel_now") await stripe.subscriptions.cancel(subscriptionId, { prorate: false, invoice_now: false, cancellation_details: { comment: `clipify-migration:${migrationId}` } }, { idempotencyKey: `migration-cancel-now:${migrationId}` });
	else await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true, metadata: { clipifyMigrationId: migrationId } }, { idempotencyKey: `migration-cancel-period-end:${migrationId}` });
}
