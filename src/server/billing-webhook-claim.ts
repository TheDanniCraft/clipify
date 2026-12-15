import "server-only";

import { and, eq, isNull, lt, or } from "drizzle-orm";

import { db } from "@/db/client";
import { billingWebhookEventsTable } from "@/db/schema";

export type BillingProvider = "stripe" | "creem";
export type WebhookClaim = { status: "claimed"; processingStartedAt: Date } | { status: "processed" } | { status: "busy" };

const WEBHOOK_PROCESSING_LEASE_MS = 5 * 60 * 1000;

/**
 * How old a signed Stripe or Creem webhook may be. Payload Bay accepts an event at once and holds it for up to a day
 * while no deployment is reachable, and it keeps the original signature, so the providers' 5 minute default would reject
 * every event that waited. Replays stay harmless because each event ID is processed only once.
 */
export const WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 3 * 24 * 60 * 60;

/** Stripe and Creem event IDs share a format, so Creem events are stored under their own prefix. */
function storedEventId(provider: BillingProvider, id: string) {
	return provider === "stripe" ? id : `${provider}:${id}`;
}

function eventKey(provider: BillingProvider, id: string) {
	return eq(billingWebhookEventsTable.id, storedEventId(provider, id));
}

/** Claims one provider event for processing. */
export async function claimBillingWebhookEvent(provider: BillingProvider, event: { id: string; type: string }, now = new Date()): Promise<WebhookClaim> {
	const staleBefore = new Date(now.getTime() - WEBHOOK_PROCESSING_LEASE_MS);
	let existing = await db.query.billingWebhookEventsTable.findFirst({ where: eventKey(provider, event.id) });

	if (!existing) {
		const [inserted] = await db
			.insert(billingWebhookEventsTable)
			.values({ id: storedEventId(provider, event.id), provider, eventType: event.type, status: "processing", processingStartedAt: now })
			.onConflictDoNothing({ target: billingWebhookEventsTable.id })
			.returning({ id: billingWebhookEventsTable.id });
		if (inserted) return { status: "claimed", processingStartedAt: now };

		existing = await db.query.billingWebhookEventsTable.findFirst({ where: eventKey(provider, event.id) });
	}

	if (!existing) return { status: "busy" };
	if (existing.status === "processed") return { status: "processed" };
	if (existing.status === "processing" && existing.processingStartedAt && existing.processingStartedAt >= staleBefore) return { status: "busy" };

	const claimCondition = existing.status === "failed" ? and(eventKey(provider, event.id), eq(billingWebhookEventsTable.status, "failed")) : and(eventKey(provider, event.id), eq(billingWebhookEventsTable.status, "processing"), or(isNull(billingWebhookEventsTable.processingStartedAt), lt(billingWebhookEventsTable.processingStartedAt, staleBefore)));
	const [claimed] = await db
		.update(billingWebhookEventsTable)
		.set({ status: "processing", processingStartedAt: now, retryCount: existing.retryCount + 1, lastError: null })
		.where(claimCondition)
		.returning({ id: billingWebhookEventsTable.id });

	return claimed ? { status: "claimed", processingStartedAt: now } : { status: "busy" };
}

export function billingWebhookLease(provider: BillingProvider, id: string, processingStartedAt: Date) {
	return and(eventKey(provider, id), eq(billingWebhookEventsTable.status, "processing"), eq(billingWebhookEventsTable.processingStartedAt, processingStartedAt));
}

export async function finishBillingWebhookEvent(provider: BillingProvider, id: string, processingStartedAt: Date) {
	await db
		.update(billingWebhookEventsTable)
		.set({ status: "processed", processingStartedAt: null, processedAt: new Date(), lastError: null })
		.where(billingWebhookLease(provider, id, processingStartedAt));
}

export async function failBillingWebhookEvent(provider: BillingProvider, id: string, processingStartedAt: Date, message: string) {
	await db
		.update(billingWebhookEventsTable)
		.set({ status: "failed", processingStartedAt: null, lastError: message.slice(0, 2000) })
		.where(billingWebhookLease(provider, id, processingStartedAt));
}
