import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db/client";
import { billingMigrationsTable } from "@/db/schema";
import { DAY_MS, isMigrationWindowOpen } from "@lib/billingMigration";
import type { MigrationNotice } from "@lib/billingNotice";
import { getMigrationSettings, isAllowlisted } from "@/server/billing-migration/settings";
import { findStoredStripeSubscription } from "@/server/billing-migration/stripe-state";

const MOVED_STATES = ["checkout_completed", "creem_active", "stripe_cancel_scheduled", "complete"] as const;

/** Cheap, database-only check for the dashboard banner; the migration page re-reads Stripe before acting. */
export async function getMigrationNotice(userId: string, now = new Date()): Promise<MigrationNotice | null> {
	const settings = await getMigrationSettings();
	const allowlisted = settings.phase === "closed" && isAllowlisted(userId, settings);
	const windowOpen = allowlisted || isMigrationWindowOpen(settings, now);
	const afterCutoff = settings.phase === "cutoff_done" || (settings.cutoffAt !== null && now >= settings.cutoffAt);
	if (!windowOpen && !(afterCutoff && settings.lateMigrationAllowed)) return null;
	const stripe = await findStoredStripeSubscription(userId);
	if (!stripe) return null;
	const [moved] = await db
		.select({ id: billingMigrationsTable.id })
		.from(billingMigrationsTable)
		.where(and(eq(billingMigrationsTable.userId, userId), inArray(billingMigrationsTable.state, [...MOVED_STATES])))
		.limit(1);
	if (moved) return null;
	const legacyPrice = windowOpen && !stripe.subscription.cancelAtPeriodEnd;
	const bonusDays = legacyPrice ? (stripe.item.billingInterval === "year" ? settings.bonusDaysYearly : settings.bonusDaysMonthly) : 0;
	const daysLeft = windowOpen && settings.cutoffAt ? Math.max(0, Math.ceil((settings.cutoffAt.getTime() - now.getTime()) / DAY_MS)) : null;
	return { kind: "migrate", cutoffAt: windowOpen ? (settings.cutoffAt?.toISOString() ?? null) : null, bonusDays, legacyPrice, daysLeft };
}
