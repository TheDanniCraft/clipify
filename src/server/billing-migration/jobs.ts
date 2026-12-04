import "server-only";

import { and, asc, eq, inArray, isNull, lt, notExists, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { billingMigrationSettingsTable, billingMigrationsTable, billingSubscriptionItemsTable, billingSubscriptionsTable } from "@/db/schema";
import { DAY_MS, isMigrationWindowOpen, reminderDaysBeforeCutoff } from "@lib/billingMigration";
import { BillingProduct } from "@types";
import { captureUnexpectedError } from "@lib/sentryServer";
import { getStripe } from "@/server/stripe";
import { queueBillingMigrationEmail } from "@/server/notifications/billing-migration-events";
import { getMigrationSettings, type MigrationSettings } from "@/server/billing-migration/settings";
import { applyMigrationOnCreemStart } from "@/server/billing-migration/service";
import { usesE2EBillingAdapter } from "@/server/billing-migration/stripe-state";

const BATCH = 200;
const CUTOFF_BATCH = 25;
const MOVED_STATES = ["checkout_completed", "creem_active", "stripe_cancel_scheduled", "complete"] as const;

const movedMigration = (userId: typeof billingSubscriptionsTable.userId) =>
	db
		.select({ id: billingMigrationsTable.id })
		.from(billingMigrationsTable)
		.where(and(eq(billingMigrationsTable.userId, userId), inArray(billingMigrationsTable.state, [...MOVED_STATES])));

/** Entitled Stripe Pro subscribers who have not moved yet, in stable order. */
async function unmigratedStripeSubscribers(options: { onlyRenewing?: boolean; limit: number; afterId?: string }) {
	return db
		.selectDistinct({ userId: billingSubscriptionsTable.userId, subscriptionId: billingSubscriptionsTable.id, cancelAtPeriodEnd: billingSubscriptionsTable.cancelAtPeriodEnd, interval: billingSubscriptionItemsTable.billingInterval, periodEnd: billingSubscriptionsTable.currentPeriodEnd })
		.from(billingSubscriptionsTable)
		.innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id))
		.where(and(eq(billingSubscriptionsTable.provider, "stripe"), eq(billingSubscriptionItemsTable.productKey, BillingProduct.Pro), inArray(billingSubscriptionsTable.status, ["active", "trialing", "past_due", "unpaid"]), options.onlyRenewing ? eq(billingSubscriptionsTable.cancelAtPeriodEnd, false) : undefined, options.afterId ? sql`${billingSubscriptionsTable.id} > ${options.afterId}` : undefined, notExists(movedMigration(billingSubscriptionsTable.userId))))
		.orderBy(asc(billingSubscriptionsTable.id))
		.limit(options.limit);
}

function bonusFor(settings: MigrationSettings, interval: string, cancelling: boolean) {
	if (cancelling) return 0;
	return interval === "year" ? settings.bonusDaysYearly : settings.bonusDaysMonthly;
}

export async function queueMigrationAnnouncements(settings: MigrationSettings, now = new Date()) {
	if (!isMigrationWindowOpen(settings, now)) return 0;
	let queued = 0;
	let afterId: string | undefined;
	for (;;) {
		const batch = await unmigratedStripeSubscribers({ limit: BATCH, afterId });
		for (const row of batch) if (await queueBillingMigrationEmail({ userId: row.userId, event: "announcement", cutoffAt: settings.cutoffAt?.toISOString() ?? null, bonusDays: bonusFor(settings, row.interval, row.cancelAtPeriodEnd) }, `billing-migration:announcement:${row.userId}`, now)) queued += 1;
		if (batch.length < BATCH) return queued;
		afterId = batch.at(-1)!.subscriptionId;
	}
}

export async function queueMigrationReminders(settings: MigrationSettings, now = new Date()) {
	if (!settings.cutoffAt || !isMigrationWindowOpen(settings, now)) return 0;
	const daysLeft = reminderDaysBeforeCutoff(settings.cutoffAt, settings.reminderOffsetsDays, now);
	if (daysLeft === null) return 0;
	let queued = 0;
	let afterId: string | undefined;
	for (;;) {
		const batch = await unmigratedStripeSubscribers({ limit: BATCH, afterId });
		for (const row of batch) if (await queueBillingMigrationEmail({ userId: row.userId, event: "reminder", daysLeft, cutoffAt: settings.cutoffAt.toISOString(), bonusDays: bonusFor(settings, row.interval, row.cancelAtPeriodEnd) }, `billing-migration:reminder:${row.userId}:${settings.cutoffAt.getTime()}:${daysLeft}`, now)) queued += 1;
		if (batch.length < BATCH) return queued;
		afterId = batch.at(-1)!.subscriptionId;
	}
}

/** Checkouts opened but not finished within a day: mark them abandoned and nudge the user once. */
export async function handleAbandonedCheckouts(now = new Date()) {
	const stale = await db
		.update(billingMigrationsTable)
		.set({ state: "abandoned", updatedAt: now })
		.where(and(eq(billingMigrationsTable.state, "checkout_created"), lt(billingMigrationsTable.createdAt, new Date(now.getTime() - DAY_MS))))
		.returning({ id: billingMigrationsTable.id, userId: billingMigrationsTable.userId });
	for (const row of stale) await queueBillingMigrationEmail({ userId: row.userId, event: "checkout-abandoned", migrationId: row.id }, `billing-migration:abandoned:${row.userId}`, now);
	return stale.length;
}

/**
 * Retries Stripe actions that did not complete when the Creem trial started, and alerts on states
 * that need a person: a Creem subscriber whose Stripe subscription still renews.
 */
export async function reconcileMigrations(now = new Date()) {
	const pending = await db
		.select()
		.from(billingMigrationsTable)
		.where(and(eq(billingMigrationsTable.state, "creem_active"), isNull(billingMigrationsTable.stripeCancelSetAt), lt(billingMigrationsTable.updatedAt, new Date(now.getTime() - 5 * 60 * 1000))))
		.limit(50);
	for (const migration of pending) {
		if (!migration.creemSubscriptionId || !migration.creemCustomerId) continue;
		try {
			await applyMigrationOnCreemStart(migration, { creemSubscriptionId: migration.creemSubscriptionId, creemCustomerId: migration.creemCustomerId });
		} catch (error) {
			captureUnexpectedError(error, "billing-migration", "reconcile-stripe-cancel");
		}
	}
	const doubleBilled = await db.execute(sql`
		SELECT stripe.user_id
		FROM billing_subscriptions stripe
		JOIN billing_subscriptions creem ON creem.user_id = stripe.user_id AND creem.provider = 'creem' AND creem.status IN ('active','trialing','past_due')
		WHERE stripe.provider = 'stripe' AND stripe.status IN ('active','trialing') AND stripe.cancel_at_period_end = false
		LIMIT 20`);
	if (doubleBilled.rows.length) captureUnexpectedError(new Error(`${doubleBilled.rows.length} users have an active Creem subscription and a renewing Stripe subscription`), "billing-migration", "double-billing");
	return { retried: pending.length, doubleBilled: doubleBilled.rows.length };
}

export async function countCutoffTargets() {
	const [row] = await db
		.select({ count: sql<number>`count(distinct ${billingSubscriptionsTable.id})::int` })
		.from(billingSubscriptionsTable)
		.innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id))
		.where(and(eq(billingSubscriptionsTable.provider, "stripe"), eq(billingSubscriptionItemsTable.productKey, BillingProduct.Pro), inArray(billingSubscriptionsTable.status, ["active", "trialing", "past_due", "unpaid"]), eq(billingSubscriptionsTable.cancelAtPeriodEnd, false), notExists(movedMigration(billingSubscriptionsTable.userId))));
	return row?.count ?? 0;
}

/**
 * Sets cancel_at_period_end on every remaining Stripe subscription. Paid time is always honoured.
 * Runs in small batches from the scheduler, so it resumes after a restart and is safe to run twice.
 */
export async function runCutoffBatch(now = new Date()) {
	const settings = await getMigrationSettings();
	if (!settings.cutoffStartedAt || settings.cutoffCompletedAt) return { processed: 0, done: Boolean(settings.cutoffCompletedAt) };
	const batch = await unmigratedStripeSubscribers({ onlyRenewing: true, limit: CUTOFF_BATCH });
	for (const row of batch) {
		try {
			if (usesE2EBillingAdapter()) {
				await db.update(billingSubscriptionsTable).set({ cancelAtPeriodEnd: true, updatedAt: now }).where(eq(billingSubscriptionsTable.id, row.subscriptionId));
				await queueBillingMigrationEmail({ userId: row.userId, event: "cutoff-cancelled", subscriptionId: row.subscriptionId, accessEndsAt: row.periodEnd?.toISOString() ?? null }, `billing-migration:cutoff:${row.subscriptionId}`, now);
			} else {
				// The Stripe webhook sees the cutoff marker and sends the migration-specific cancellation email.
				await getStripe().subscriptions.update(row.subscriptionId, { cancel_at_period_end: true, metadata: { clipifyMigrationCutoff: "1" } }, { idempotencyKey: `migration-cutoff:${row.subscriptionId}` });
				await db.update(billingSubscriptionsTable).set({ cancelAtPeriodEnd: true, updatedAt: now }).where(eq(billingSubscriptionsTable.id, row.subscriptionId));
			}
		} catch (error) {
			captureUnexpectedError(error, "billing-migration", "cutoff");
		}
	}
	if (batch.length < CUTOFF_BATCH && (await countCutoffTargets()) === 0) {
		await db.update(billingMigrationSettingsTable).set({ cutoffCompletedAt: now, phase: "cutoff_done", updatedAt: now }).where(eq(billingMigrationSettingsTable.id, 1));
		return { processed: batch.length, done: true };
	}
	return { processed: batch.length, done: false };
}

declare global {
	var __billingMigrationJobsLastRun: number | undefined;
}

/** Called from the lifecycle scheduler every minute; the email and reconcile passes run every 15 minutes. */
export async function runBillingMigrationJobs(now = new Date()) {
	const settings = await getMigrationSettings();
	await runCutoffBatch(now);
	if (globalThis.__billingMigrationJobsLastRun && now.getTime() - globalThis.__billingMigrationJobsLastRun < 15 * 60 * 1000) return;
	globalThis.__billingMigrationJobsLastRun = now.getTime();
	if (settings.phase === "closed" && !settings.creemAllowlistUserIds.length) return;
	await queueMigrationAnnouncements(settings, now);
	await queueMigrationReminders(settings, now);
	await handleAbandonedCheckouts(now);
	await reconcileMigrations(now);
}
