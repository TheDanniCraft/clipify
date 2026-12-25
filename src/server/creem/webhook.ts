import "server-only";

import type { WebhookEventEntity } from "creem/models/components";

import { db } from "@/db/client";
import { applyMigrationOnCreemStart, findMigrationForCreem, recordMigrationCheckoutCompleted } from "@/server/billing-migration/service";
import { creemId, getCreemSubscription } from "@/server/creem/client";
import { findUserByCreemCustomer, snapshotCreemSubscription, syncCreemSubscription } from "@/server/creem/sync";
import { markGiftPaid, recordCardGift, takeBackRefundedGift } from "@/server/gifts";
import { queueProPaymentEmail } from "@/server/notifications/pro-events";
import { queueBillingMigrationEmail } from "@/server/notifications/billing-migration-events";
import { recordProductOutcome } from "@/server/product-outcomes";
import { captureUnexpectedError } from "@lib/sentryServer";
import { BillingProduct } from "@types";

export const HANDLED_CREEM_EVENTS = new Set(["checkout.completed", "subscription.active", "subscription.trialing", "subscription.paid", "subscription.past_due", "subscription.unpaid", "subscription.scheduled_cancel", "subscription.canceled", "subscription.expired", "subscription.paused", "subscription.update", "refund.created", "dispute.created"]);
const STARTS_MIGRATION = new Set(["subscription.trialing", "subscription.active", "subscription.paid"]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Reminders before the first Creem charge, and a notice if that charge fails. Dedupe keys make replays harmless. */
async function queueMigrationChargeNotices(userId: string, migrationId: string, snapshot: ReturnType<typeof snapshotCreemSubscription>) {
	if (snapshot.status === "trialing" && snapshot.currentPeriodEnd) {
		const firstChargeAt = snapshot.currentPeriodEnd.toISOString();
		for (const daysLeft of [7, 1]) {
			const at = new Date(snapshot.currentPeriodEnd.getTime() - daysLeft * DAY_MS);
			if (at.getTime() > Date.now()) await queueBillingMigrationEmail({ userId, event: "first-charge", daysLeft, firstChargeAt, migrationId, subscriptionId: snapshot.id, price: snapshot.product.price ? new Intl.NumberFormat("en", { style: "currency", currency: snapshot.product.currency || "EUR" }).format(snapshot.product.price / 100) : null }, `billing-migration:first-charge:${snapshot.id}:${daysLeft}:${firstChargeAt}`, at);
		}
	}
	if (snapshot.status === "past_due" || snapshot.status === "unpaid") await queueBillingMigrationEmail({ userId, event: "first-charge-failed", migrationId, subscriptionId: snapshot.id }, `billing-migration:first-charge-failed:${snapshot.id}`);
}

function stringValue(value: unknown) {
	return typeof value === "string" && value ? value : null;
}

/**
 * Handles one verified Creem event. Handlers are idempotent per event ID (the route claims it) and per
 * business key: subscription rows only move forward in event time, migrations only move forward in state.
 */
export async function processCreemEvent(event: Exclude<WebhookEventEntity, { eventType: "UNKNOWN" }>) {
	switch (event.eventType) {
		case "checkout.completed": {
			const checkout = event.object;
			const metadata = checkout.metadata ?? {};
			if (metadata.product === "pro_gift") {
				await markGiftPaid({ giftId: stringValue(metadata.giftId), checkoutId: checkout.id, orderId: creemId(checkout.order as string | { id: string } | undefined) }, new Date(event.createdAt));
				return;
			}
			const userId = stringValue(metadata.userId);
			const subscriptionId = creemId(checkout.subscription as string | { id: string } | undefined);
			const customerId = creemId(checkout.customer as string | { id: string } | undefined);
			const migration = await findMigrationForCreem({ migrationId: stringValue(metadata.migrationId), requestId: checkout.requestId ?? null, creemSubscriptionId: subscriptionId });
			if (migration) await recordMigrationCheckoutCompleted(migration, { creemSubscriptionId: subscriptionId, creemCustomerId: customerId, checkoutId: checkout.id });
			if (subscriptionId) {
				// The checkout payload may carry only the ID; read the subscription so the row is complete.
				const subscription = typeof checkout.subscription === "object" && checkout.subscription ? checkout.subscription : await getCreemSubscription(subscriptionId);
				await syncCreemSubscription(snapshotCreemSubscription({ ...subscription, metadata: { ...metadata, ...(subscription.metadata ?? {}) } }), event.createdAt, userId);
			}
			const cardGiftId = stringValue(metadata.cardGiftId);
			if (cardGiftId && userId) await recordCardGift(cardGiftId, userId, new Date(event.createdAt));
			return;
		}
		case "subscription.active":
		case "subscription.trialing":
		case "subscription.paid":
		case "subscription.past_due":
		case "subscription.unpaid":
		case "subscription.scheduled_cancel":
		case "subscription.canceled":
		case "subscription.expired":
		case "subscription.paused":
		case "subscription.update": {
			const subscription = event.object;
			const snapshot = snapshotCreemSubscription(subscription);
			const migration = await findMigrationForCreem({ migrationId: stringValue(snapshot.metadata.migrationId), creemSubscriptionId: snapshot.id });
			const result = await syncCreemSubscription(snapshot, event.createdAt, migration?.userId ?? null);
			if (migration && STARTS_MIGRATION.has(event.eventType) && ["trialing", "active"].includes(snapshot.status)) await applyMigrationOnCreemStart(migration, { creemSubscriptionId: snapshot.id, creemCustomerId: snapshot.customerId });
			if (migration) await queueMigrationChargeNotices(result.userId, migration.id, snapshot);
			if (event.eventType === "subscription.paid" && result.product.product === BillingProduct.Pro) {
				const transaction = subscription.lastTransaction;
				const transactionId = subscription.lastTransactionId ?? transaction?.id ?? event.id;
				const amountPaid = transaction?.amountPaid ?? transaction?.amount ?? 0;
				// A migrating user has been Pro all along, so their first Creem charge reads as a renewal.
				const billingReason = migration || (!result.ignoredAsStale && result.previousStatus === "active") ? "subscription_cycle" : "subscription_create";
				await db.transaction(async (tx) => {
					await queueProPaymentEmail({ userId: result.userId, subscriptionId: snapshot.id, invoiceId: transactionId, amountPaid, billingReason }, tx);
					if (amountPaid > 0) await recordProductOutcome({ outcome: "payment_verified", creatorId: result.userId, key: transactionId, occurredAt: new Date(event.createdAt), metadata: { amountMinor: amountPaid, currency: transaction?.currency ?? "eur", billingReason, source: "creem" } }, tx);
				});
			}
			if (event.eventType === "subscription.past_due") await recordProductOutcome({ outcome: "payment_failed", creatorId: result.userId, key: event.id, occurredAt: new Date(event.createdAt), metadata: { source: "creem" } });
			return;
		}
		case "refund.created": {
			const refund = event.object;
			await takeBackRefundedGift({
				checkoutId: creemId(refund.checkout as string | { id: string } | undefined),
				orderId: creemId(refund.order as string | { id: string } | undefined) ?? refund.transaction.order ?? null,
				isFull: refund.refundAmount >= (refund.transaction.amountPaid ?? refund.transaction.amount),
			});
			const customerId = creemId(refund.customer as string | { id: string } | undefined) ?? refund.transaction.customer ?? null;
			if (!customerId || refund.refundAmount <= 0) return;
			const owner = await findUserByCreemCustomer(customerId);
			if (owner) await recordProductOutcome({ outcome: "refund_succeeded", creatorId: owner, key: refund.id, occurredAt: new Date(event.createdAt), metadata: { amountMinor: refund.refundAmount, currency: refund.refundCurrency, source: "creem" } });
			return;
		}
		case "dispute.created": {
			captureUnexpectedError(new Error(`Creem dispute ${event.object.id} opened`), "creem-webhook", "dispute.created");
			return;
		}
		default:
			return;
	}
}
