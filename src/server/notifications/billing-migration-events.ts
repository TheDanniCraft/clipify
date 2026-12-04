import { and, eq, inArray } from "drizzle-orm";

import { db, type QueryClient } from "@/db/client";
import { billingMigrationsTable, billingSubscriptionItemsTable, billingSubscriptionsTable, notificationOutboxTable, usersTable } from "@/db/schema";
import { BillingProduct } from "@types";
import type { BillingMigrationEmail } from "./templates/billing-migration";
import type { DeliveryRecord } from "./delivery";

type MigrationEmailPayload = Omit<BillingMigrationEmail, "name" | "type"> & { userId: string; migrationId?: string; subscriptionId?: string };

/** Queues one migration email through the shared outbox. The dedupe key makes every reminder send at most once. */
export async function queueBillingMigrationEmail(payload: MigrationEmailPayload, dedupeKey: string, scheduledAt = new Date(), client: QueryClient = db) {
	const [user] = await client.select({ email: usersTable.email, name: usersTable.username }).from(usersTable).where(eq(usersTable.id, payload.userId)).limit(1);
	if (!user?.email) return false;
	const inserted = await client
		.insert(notificationOutboxTable)
		.values({ eventType: "billing-migration", templateVersion: "billing-migration-v1", recipient: user.email, locale: "en", payload: { type: "billing-migration", name: user.name, ...payload }, dedupeKey, scheduledAt })
		.onConflictDoNothing({ target: notificationOutboxTable.dedupeKey })
		.returning({ id: notificationOutboxTable.id });
	return inserted.length > 0;
}

const MIGRATED_STATES = ["checkout_completed", "creem_active", "stripe_cancel_scheduled", "complete"] as const;

async function hasMigrated(userId: string) {
	const [row] = await db
		.select({ id: billingMigrationsTable.id })
		.from(billingMigrationsTable)
		.where(and(eq(billingMigrationsTable.userId, userId), inArray(billingMigrationsTable.state, [...MIGRATED_STATES])))
		.limit(1);
	return Boolean(row);
}

async function hasEntitledStripe(userId: string) {
	const [row] = await db
		.select({ id: billingSubscriptionsTable.id })
		.from(billingSubscriptionsTable)
		.innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id))
		.where(and(eq(billingSubscriptionsTable.userId, userId), eq(billingSubscriptionsTable.provider, "stripe"), eq(billingSubscriptionItemsTable.productKey, BillingProduct.Pro), inArray(billingSubscriptionsTable.status, ["active", "trialing", "past_due", "unpaid"])))
		.limit(1);
	return Boolean(row);
}

async function subscription(id: unknown) {
	if (typeof id !== "string") return null;
	const [row] = await db.select().from(billingSubscriptionsTable).where(eq(billingSubscriptionsTable.id, id)).limit(1);
	return row ?? null;
}

/** Re-checks a queued migration email right before sending, so nobody is nagged after they moved. */
export async function billingMigrationNoticeApplies(record: DeliveryRecord): Promise<boolean> {
	const userId = String(record.payload.userId ?? "");
	if (!userId) return false;
	switch (record.payload.event) {
		case "announcement":
		case "reminder":
			return (await hasEntitledStripe(userId)) && !(await hasMigrated(userId));
		case "checkout-abandoned": {
			if (await hasMigrated(userId)) return false;
			return hasEntitledStripe(userId);
		}
		case "first-charge": {
			const row = await subscription(record.payload.subscriptionId);
			return Boolean(row && row.provider === "creem" && row.status === "trialing" && !row.cancelAtPeriodEnd && row.currentPeriodEnd?.toISOString() === record.payload.firstChargeAt);
		}
		case "first-charge-failed": {
			const row = await subscription(record.payload.subscriptionId);
			return Boolean(row && row.provider === "creem" && ["past_due", "unpaid"].includes(row.status));
		}
		case "cutoff-cancelled": {
			const row = await subscription(record.payload.subscriptionId);
			return Boolean(row && row.provider === "stripe" && row.cancelAtPeriodEnd) && !(await hasMigrated(userId));
		}
		default:
			return false;
	}
}
