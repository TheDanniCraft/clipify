import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { db, type QueryClient } from "@/db/client";
import { billingMigrationsTable, billingSubscriptionItemsTable, billingSubscriptionsTable } from "@/db/schema";
import { recomputeBillingEntitlements } from "@/server/billing";
import { resolveCreemProductKey } from "@/server/creem/catalog";
import { creemId } from "@/server/creem/client";
import { queueCancellationEmail, queueSubscriptionCancellationReminders } from "@/server/notifications/benefit-events";
import { queuePaymentRecoveryEnded } from "@/server/notifications/pro-events";
import { billingIntervalForCycle, cycleForCreemBillingPeriod } from "@lib/creemCatalog";
import { BillingProduct } from "@types";

/** The fields of a Creem subscription we persist, from a webhook payload or an API read. */
export type CreemSubscriptionSnapshot = {
	id: string;
	status: string;
	customerId: string;
	product: { id: string; externalId?: string | null; billingPeriod?: string | null; price?: number | null; currency?: string | null };
	currentPeriodStart: Date | null;
	currentPeriodEnd: Date | null;
	canceledAt: Date | null;
	metadata: Record<string, unknown>;
};

type CreemLikeSubscription = {
	id: string;
	status: string;
	customer: string | { id: string };
	product: string | { id: string; externalId?: string | null; billingPeriod?: string | null; price?: number | null; currency?: string | null };
	currentPeriodStartDate?: Date | null;
	currentPeriodEndDate?: Date | null;
	nextTransactionDate?: Date | null;
	canceledAt?: Date | null;
	metadata?: Record<string, unknown> | null;
};

export function snapshotCreemSubscription(subscription: CreemLikeSubscription): CreemSubscriptionSnapshot {
	const customerId = creemId(subscription.customer);
	if (!customerId) throw new Error(`Creem subscription ${subscription.id} has no customer`);
	const product = typeof subscription.product === "string" ? { id: subscription.product } : subscription.product;
	return {
		id: subscription.id,
		status: subscription.status,
		customerId,
		product,
		currentPeriodStart: subscription.currentPeriodStartDate ?? null,
		// A trial's period ends when the trial ends; fall back to the next charge date if Creem omits it.
		currentPeriodEnd: subscription.currentPeriodEndDate ?? subscription.nextTransactionDate ?? null,
		canceledAt: subscription.canceledAt ?? null,
		metadata: subscription.metadata ?? {},
	};
}

/**
 * Maps Creem statuses onto the status vocabulary the rest of Clipify already uses for Stripe.
 * `scheduled_cancel` keeps access until the period ends, like Stripe's cancel_at_period_end.
 */
export function normalizeCreemStatus(status: string, previousStatus: string | null | undefined): { status: string; cancelAtPeriodEnd: boolean } {
	switch (status) {
		case "active":
		case "trialing":
		case "past_due":
		case "unpaid":
		case "paused":
			return { status, cancelAtPeriodEnd: false };
		case "scheduled_cancel":
			return { status: previousStatus === "trialing" ? "trialing" : "active", cancelAtPeriodEnd: true };
		case "canceled":
		case "expired":
			return { status: "canceled", cancelAtPeriodEnd: false };
		default:
			return { status: "incomplete", cancelAtPeriodEnd: false };
	}
}

const ENTITLED = ["active", "trialing", "past_due"];

async function resolveUserId(snapshot: CreemSubscriptionSnapshot, fallbackUserId: string | null | undefined, client: QueryClient) {
	const fromMetadata = typeof snapshot.metadata.userId === "string" ? snapshot.metadata.userId : null;
	if (fromMetadata) return fromMetadata;
	if (fallbackUserId) return fallbackUserId;
	const [migration] = await client.select({ userId: billingMigrationsTable.userId }).from(billingMigrationsTable).where(eq(billingMigrationsTable.creemSubscriptionId, snapshot.id)).limit(1);
	if (migration) return migration.userId;
	const [existing] = await client
		.select({ userId: billingSubscriptionsTable.userId })
		.from(billingSubscriptionsTable)
		.where(and(eq(billingSubscriptionsTable.provider, "creem"), eq(billingSubscriptionsTable.id, snapshot.id)))
		.limit(1);
	if (existing) return existing.userId;
	return findUserByCreemCustomer(snapshot.customerId, client);
}

/** The one user a Creem customer belongs to, from their Creem subscription rows; null when unknown or ambiguous. */
export async function findUserByCreemCustomer(customerId: string, client: QueryClient = db) {
	const owners = await client
		.selectDistinct({ userId: billingSubscriptionsTable.userId })
		.from(billingSubscriptionsTable)
		.where(and(eq(billingSubscriptionsTable.provider, "creem"), eq(billingSubscriptionsTable.creemCustomerId, customerId)))
		.limit(2);
	return owners.length === 1 ? owners[0].userId : null;
}

type Previous = typeof billingSubscriptionsTable.$inferSelect | undefined;

async function queueCreemTransition(input: { snapshot: CreemSubscriptionSnapshot; previous: Previous; next: { status: string; cancelAtPeriodEnd: boolean }; userId: string; eventSeconds: number }, tx: QueryClient) {
	const { snapshot, previous, next, userId, eventSeconds } = input;
	const recoveryFailed = next.status === "unpaid" || (next.status === "canceled" && ["past_due", "unpaid"].includes(previous?.status ?? ""));
	if (previous && recoveryFailed && ENTITLED.includes(previous.status) && ["unpaid", "canceled"].includes(next.status)) await queuePaymentRecoveryEnded({ userId, subscriptionId: snapshot.id, eventCreated: eventSeconds }, tx);
	const newlyCanceled = (!previous?.cancelAtPeriodEnd && next.cancelAtPeriodEnd) || (previous && previous.status !== "canceled" && next.status === "canceled" && !previous.cancelAtPeriodEnd);
	if (newlyCanceled && !recoveryFailed) await queueCancellationEmail({ subscriptionId: snapshot.id, userId, eventCreated: eventSeconds, benefit: "pro", endsAt: next.status === "canceled" ? null : snapshot.currentPeriodEnd }, tx);
	if (snapshot.currentPeriodEnd && next.cancelAtPeriodEnd && ENTITLED.includes(next.status)) await queueSubscriptionCancellationReminders({ subscriptionId: snapshot.id, userId, endsAt: snapshot.currentPeriodEnd }, tx);
	if (snapshot.currentPeriodEnd && next.status === "canceled" && previous?.cancelAtPeriodEnd && !recoveryFailed) await queueSubscriptionCancellationReminders({ subscriptionId: snapshot.id, userId, endsAt: snapshot.currentPeriodEnd, ended: true }, tx);
}

export class CreemSubscriptionIdCollisionError extends Error {}

/**
 * Persists a Creem subscription in the shared billing tables and recomputes the user's single Pro flag.
 * Events are applied in creation order; an older event never overwrites a newer one.
 * A Creem `canceled` event only touches the Creem row: the user's Stripe row keeps its own lifecycle.
 */
export async function syncCreemSubscription(snapshot: CreemSubscriptionSnapshot, eventCreatedMs: number, fallbackUserId?: string | null) {
	const userId = await resolveUserId(snapshot, fallbackUserId, db);
	if (!userId) throw new Error(`No Clipify user found for Creem subscription ${snapshot.id}`);
	const spec = await resolveCreemProductKey(snapshot.product);
	if (!spec) throw new Error(`Unable to resolve billing product for Creem product ${snapshot.product.id}`);
	const cycle = cycleForCreemBillingPeriod(snapshot.product.billingPeriod) ?? spec.cycle;

	const applied = await db.transaction(async (tx) => {
		const [previous] = await tx.select().from(billingSubscriptionsTable).where(eq(billingSubscriptionsTable.id, snapshot.id)).limit(1).for("update");
		if (previous && previous.provider !== "creem") throw new CreemSubscriptionIdCollisionError(`Creem subscription ${snapshot.id} collides with a ${previous.provider} subscription`);
		if (previous && previous.userId !== userId) throw new Error(`Creem subscription ${snapshot.id} belongs to another user`);
		const next = normalizeCreemStatus(snapshot.status, previous?.status);
		const now = new Date();
		const values = {
			status: next.status,
			creemCustomerId: snapshot.customerId,
			currentPeriodStart: snapshot.currentPeriodStart,
			currentPeriodEnd: snapshot.currentPeriodEnd,
			cancelAtPeriodEnd: next.cancelAtPeriodEnd,
			canceledAt: snapshot.canceledAt ?? (next.status === "canceled" ? now : null),
			latestCreemEventCreated: eventCreatedMs,
			updatedAt: now,
		};
		const [updated] = await tx
			.insert(billingSubscriptionsTable)
			.values({ id: snapshot.id, userId, provider: "creem", ...values })
			.onConflictDoUpdate({ target: billingSubscriptionsTable.id, set: values, setWhere: sql`${billingSubscriptionsTable.provider} = 'creem' AND ${billingSubscriptionsTable.latestCreemEventCreated} < ${eventCreatedMs}` })
			.returning({ id: billingSubscriptionsTable.id });
		if (!updated) return null;

		await tx.delete(billingSubscriptionItemsTable).where(eq(billingSubscriptionItemsTable.subscriptionId, snapshot.id));
		await tx.insert(billingSubscriptionItemsTable).values({
			id: `${snapshot.id}:${spec.product}`,
			subscriptionId: snapshot.id,
			productKey: spec.product,
			creemProductId: snapshot.product.id,
			unitAmount: snapshot.product.price ?? spec.price,
			currency: (snapshot.product.currency ?? spec.currency).toLowerCase(),
			billingInterval: billingIntervalForCycle(cycle),
			quantity: 1,
			updatedAt: now,
		});
		if (spec.product === BillingProduct.Pro) await queueCreemTransition({ snapshot, previous, next, userId, eventSeconds: Math.floor(eventCreatedMs / 1000) }, tx);
		return { previousStatus: previous?.status ?? null, status: next.status };
	});
	if (!applied) return { userId, ignoredAsStale: true as const, product: spec };

	await recomputeBillingEntitlements(userId, { creemCustomerId: snapshot.customerId });
	return { userId, ignoredAsStale: false as const, product: spec, ...applied };
}
