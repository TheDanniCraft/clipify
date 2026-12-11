import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { billingMigrationsTable, billingSubscriptionsTable } from "@/db/schema";
import { decideMigrationOffer, stripeActionForCurrentStatus, type MigrationCycle, type MigrationIneligible, type MigrationOffer } from "@lib/billingMigration";
import { BillingProduct } from "@types";
import { resolveCreemDisplayPrices, resolveCreemProduct } from "@/server/creem/catalog";
import { migrationCheckoutPricing } from "@lib/creemCatalog";
import { createCreemCheckout } from "@/server/creem/client";
import { getMigrationSettings, isAllowlisted } from "@/server/billing-migration/settings";
import { applyStripeAction, currentStripeState, readLiveStripeState, usesE2EBillingAdapter } from "@/server/billing-migration/stripe-state";
import { captureUnexpectedError } from "@lib/sentryServer";

export type MigrationRow = typeof billingMigrationsTable.$inferSelect;
export const OPEN_MIGRATION_STATES = ["checkout_created", "checkout_completed", "creem_active", "stripe_cancel_scheduled"] as const;
const CHECKOUT_STALE_MS = 2 * 60 * 60 * 1000;

export type MigrationStage = "not_started" | "checkout_open" | "checkout_done" | "creem_active" | "stripe_cancel_scheduled" | "complete";

type DisplayPrice = { amount: number; currency: string; formatted: string };
export type MigrationOfferView = Omit<MigrationOffer, "stripePeriodEnd" | "firstChargeAt" | "blockedUntil"> & { stripePeriodEnd: string | null; firstChargeAt: string; blockedUntil: string | null; price: DisplayPrice; standardPrice: DisplayPrice };

export type MigrationView = {
	stage: MigrationStage;
	windowOpen: boolean;
	cutoffAt: string | null;
	offer: MigrationOfferView | null;
	/** The same move on the yearly plan, offered to monthly subscribers. */
	yearlyOffer: MigrationOfferView | null;
	ineligibleReason: MigrationIneligible["reason"] | null;
	migration: { id: string; state: MigrationRow["state"]; tier: MigrationRow["tier"]; trialDays: number; bonusDays: number; legacyPrice: boolean; planCycle: "monthly" | "yearly"; stripePeriodEnd: string | null; firstChargeAt: string | null; checkoutUrl: string | null; lastError: string | null } | null;
};

function stageFor(row: MigrationRow | null): MigrationStage {
	if (!row) return "not_started";
	switch (row.state) {
		case "checkout_created":
			return "checkout_open";
		case "checkout_completed":
			return "checkout_done";
		case "creem_active":
			return "creem_active";
		case "stripe_cancel_scheduled":
			return "stripe_cancel_scheduled";
		case "complete":
			return "complete";
		default:
			return "not_started";
	}
}

async function latestMigration(userId: string) {
	const [row] = await db.select().from(billingMigrationsTable).where(eq(billingMigrationsTable.userId, userId)).orderBy(desc(billingMigrationsTable.createdAt)).limit(1);
	return row ?? null;
}

function viewRow(row: MigrationRow): NonNullable<MigrationView["migration"]> {
	return { id: row.id, state: row.state, tier: row.tier, trialDays: row.trialDays, bonusDays: row.bonusDays, legacyPrice: row.legacyPrice, planCycle: row.planCycle, stripePeriodEnd: row.stripePeriodEndAtStart?.toISOString() ?? null, firstChargeAt: row.firstChargeAt?.toISOString() ?? null, checkoutUrl: row.state === "checkout_created" ? row.creemCheckoutUrl : null, lastError: row.lastError };
}

export async function computeOffer(userId: string, now = new Date(), cycle?: MigrationCycle) {
	const settings = await getMigrationSettings();
	const stripe = await currentStripeState(userId);
	const forceWindowOpen = settings.phase === "closed" && isAllowlisted(userId, settings);
	return { settings, stripe, offer: decideMigrationOffer(stripe, settings, now, { forceWindowOpen, cycle }), yearly: stripe?.cycle === "monthly" ? decideMigrationOffer(stripe, settings, now, { forceWindowOpen, cycle: "yearly" }) : null };
}

export async function getMigrationView(userId: string, now = new Date()): Promise<MigrationView> {
	const settings = await getMigrationSettings();
	const latest = await latestMigration(userId);
	const isOpenOrDone = latest && [...OPEN_MIGRATION_STATES, "complete"].includes(latest.state as (typeof OPEN_MIGRATION_STATES)[number]);
	const stage = isOpenOrDone ? stageFor(latest) : "not_started";
	const windowOpen = (settings.phase === "closed" && isAllowlisted(userId, settings)) || ((settings.phase === "open" || settings.phase === "cutoff_scheduled") && (!settings.cutoffAt || now < settings.cutoffAt));
	const base = { stage, windowOpen, cutoffAt: settings.cutoffAt?.toISOString() ?? null, migration: latest && isOpenOrDone ? viewRow(latest) : null };
	if (stage !== "not_started" && stage !== "checkout_open") return { ...base, offer: null, yearlyOffer: null, ineligibleReason: null };

	const { offer, yearly } = await computeOffer(userId, now);
	if (offer.kind === "ineligible") return { ...base, offer: null, yearlyOffer: null, ineligibleReason: offer.reason };
	const [legacy, standard] = await Promise.all([resolveCreemDisplayPrices("early_supporter"), resolveCreemDisplayPrices("standard")]);
	const toView = (entry: MigrationOffer): MigrationOfferView => ({ ...entry, stripePeriodEnd: entry.stripePeriodEnd?.toISOString() ?? null, firstChargeAt: entry.firstChargeAt.toISOString(), blockedUntil: entry.blockedUntil?.toISOString() ?? null, price: (entry.legacyPrice ? legacy : standard)[entry.cycle], standardPrice: standard[entry.cycle] });
	return { ...base, ineligibleReason: null, offer: toView(offer), yearlyOffer: yearly?.kind === "offer" ? toView(yearly) : null };
}

export type StartMigrationResult = { ok: true; url: string } | { ok: false; code: "NOT_ELIGIBLE" | "RENEWAL_TOO_SOON" | "IN_PROGRESS" | "ALREADY_MIGRATED" | "CHECKOUT_FAILED"; reason?: MigrationIneligible["reason"]; retryAt?: string };

/**
 * Creates the migration checkout at click time. One open migration per user (advisory lock plus a
 * partial unique index); the Creem request_id makes a repeated create return the same checkout.
 */
export async function startMigration(user: { id: string; email: string }, successUrl: string, now = new Date(), options: { cycle?: MigrationCycle } = {}): Promise<StartMigrationResult> {
	const { offer } = await computeOffer(user.id, now, options.cycle);
	const reserved = await db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing-migration:${user.id}`}))`);
		const [open] = await tx
			.select()
			.from(billingMigrationsTable)
			.where(and(eq(billingMigrationsTable.userId, user.id), inArray(billingMigrationsTable.state, [...OPEN_MIGRATION_STATES])))
			.limit(1)
			.for("update");
		if (open && open.state !== "checkout_created") return { kind: "done" as const };
		// A checkout for the other billing cycle is replaced, so switching between monthly and yearly opens the right one.
		const sameCycle = offer.kind !== "offer" || open?.planCycle === offer.cycle;
		if (open && open.creemCheckoutUrl && sameCycle && now.getTime() - open.createdAt.getTime() < CHECKOUT_STALE_MS) return { kind: "reuse" as const, url: open.creemCheckoutUrl };
		if (open && !open.creemCheckoutUrl && now.getTime() - open.createdAt.getTime() < 60_000) return { kind: "in_progress" as const };
		if (open) await tx.update(billingMigrationsTable).set({ state: "abandoned", updatedAt: now }).where(eq(billingMigrationsTable.id, open.id));
		if (offer.kind === "ineligible") return { kind: "ineligible" as const, reason: offer.reason };
		if (offer.blockedUntil) return { kind: "blocked" as const, retryAt: offer.blockedUntil };
		const product = usesE2EBillingAdapter() ? { productId: `e2e-creem-standard-${offer.cycle}` } : await resolveCreemProduct(BillingProduct.Pro, offer.cycle);
		const [row] = await tx
			.insert(billingMigrationsTable)
			.values({ userId: user.id, state: "checkout_created", tier: offer.tier, legacyPrice: offer.legacyPrice, stripeAction: offer.stripeAction, stripeSubscriptionId: offer.stripeSubscriptionId, planCycle: offer.cycle, stripePeriodEndAtStart: offer.stripePeriodEnd, trialDays: offer.trialDays, bonusDays: offer.bonusDays, requestId: `migration_${randomUUID()}`, creemProductId: product.productId, firstChargeAt: offer.firstChargeAt })
			.returning();
		return { kind: "created" as const, row: row! };
	});

	if (reserved.kind === "done") return { ok: false, code: "ALREADY_MIGRATED" };
	if (reserved.kind === "reuse") return { ok: true, url: reserved.url };
	if (reserved.kind === "in_progress") return { ok: false, code: "IN_PROGRESS" };
	if (reserved.kind === "ineligible") return { ok: false, code: "NOT_ELIGIBLE", reason: reserved.reason };
	if (reserved.kind === "blocked") return { ok: false, code: "RENEWAL_TOO_SOON", retryAt: reserved.retryAt.toISOString() };

	const row = reserved.row;
	try {
		const success = new URL(successUrl);
		success.searchParams.set("migration", row.id);
		const checkout = usesE2EBillingAdapter() ? { id: `e2e-checkout-${row.id}`, checkoutUrl: success.toString() } : await createCreemCheckout({ productId: row.creemProductId, discountCode: migrationCheckoutPricing({ legacyPrice: row.legacyPrice, cycle: row.planCycle }).discountCode, requestId: row.requestId, email: user.email, successUrl: success.toString(), trialPeriodDays: row.trialDays || undefined, metadata: { userId: user.id, migrationId: row.id, kind: "migration", tier: row.tier } });
		if (!checkout.checkoutUrl) throw new Error("Creem returned no checkout URL");
		await db.update(billingMigrationsTable).set({ creemCheckoutId: checkout.id, creemCheckoutUrl: checkout.checkoutUrl, updatedAt: new Date() }).where(eq(billingMigrationsTable.id, row.id));
		return { ok: true, url: checkout.checkoutUrl };
	} catch (error) {
		const message = error instanceof Error ? error.message : "Creem checkout failed";
		await db
			.update(billingMigrationsTable)
			.set({ state: "failed", lastError: message.slice(0, 500), updatedAt: new Date() })
			.where(eq(billingMigrationsTable.id, row.id));
		captureUnexpectedError(error, "billing-migration", "create-checkout");
		return { ok: false, code: "CHECKOUT_FAILED" };
	}
}

export async function findMigrationForCreem(input: { migrationId?: string | null; creemSubscriptionId?: string | null; requestId?: string | null }) {
	const conditions = [input.migrationId && /^[0-9a-f-]{36}$/i.test(input.migrationId) ? eq(billingMigrationsTable.id, input.migrationId) : null, input.creemSubscriptionId ? eq(billingMigrationsTable.creemSubscriptionId, input.creemSubscriptionId) : null, input.requestId ? eq(billingMigrationsTable.requestId, input.requestId) : null].filter((condition): condition is NonNullable<typeof condition> => condition !== null);
	for (const condition of conditions) {
		const [row] = await db.select().from(billingMigrationsTable).where(condition).limit(1);
		if (row) return row;
	}
	return null;
}

/** checkout.completed. Events can arrive in any order, so this never moves a migration backwards. */
export async function recordMigrationCheckoutCompleted(migration: MigrationRow, details: { creemSubscriptionId: string | null; creemCustomerId: string | null; checkoutId: string }) {
	await db
		.update(billingMigrationsTable)
		.set({ creemSubscriptionId: details.creemSubscriptionId ?? migration.creemSubscriptionId, creemCustomerId: details.creemCustomerId ?? migration.creemCustomerId, creemCheckoutId: migration.creemCheckoutId ?? details.checkoutId, state: migration.state === "checkout_created" || migration.state === "abandoned" || migration.state === "failed" ? "checkout_completed" : migration.state, updatedAt: new Date() })
		.where(eq(billingMigrationsTable.id, migration.id));
}

/**
 * Creem trial (or first period) started: re-read Stripe, then apply the action its current status calls for.
 * Idempotent: a migration whose Stripe action is already recorded is left alone.
 */
export async function applyMigrationOnCreemStart(migration: MigrationRow, details: { creemSubscriptionId: string; creemCustomerId: string }) {
	if (migration.stripeCancelSetAt || migration.state === "complete") return migration;
	const now = new Date();
	await db
		.update(billingMigrationsTable)
		.set({ creemSubscriptionId: details.creemSubscriptionId, creemCustomerId: details.creemCustomerId, state: "creem_active", updatedAt: now })
		.where(and(eq(billingMigrationsTable.id, migration.id), inArray(billingMigrationsTable.state, ["checkout_created", "checkout_completed", "creem_active", "abandoned", "failed"])));

	try {
		const live = usesE2EBillingAdapter() ? await readStoredStripeForE2E(migration.stripeSubscriptionId) : await readLiveStripeState(migration.stripeSubscriptionId);
		if (live.id !== migration.stripeSubscriptionId) throw new Error(`Stripe subscription mismatch for migration ${migration.id}`);
		const periodChanged = migration.stripePeriodEndAtStart && live.currentPeriodEnd && Math.abs(live.currentPeriodEnd.getTime() - migration.stripePeriodEndAtStart.getTime()) > 60_000;
		const action = stripeActionForCurrentStatus(live);
		if (action !== "none") await applyStripeAction(migration.stripeSubscriptionId, action, migration.id);
		const terminal = action === "cancel_now" || live.status === "canceled";
		await db
			.update(billingMigrationsTable)
			.set({ state: terminal ? "complete" : "stripe_cancel_scheduled", stripeCancelSetAt: now, lastError: periodChanged ? "Stripe period end changed between checkout and trial start" : null, updatedAt: now })
			.where(eq(billingMigrationsTable.id, migration.id));
		if (periodChanged) captureUnexpectedError(new Error(`Stripe period end changed during migration ${migration.id}`), "billing-migration", "period-race");
	} catch (error) {
		const message = error instanceof Error ? error.message : "Stripe action failed";
		await db
			.update(billingMigrationsTable)
			.set({ lastError: message.slice(0, 500), updatedAt: new Date() })
			.where(eq(billingMigrationsTable.id, migration.id));
		throw error;
	}
	return migration;
}

async function readStoredStripeForE2E(subscriptionId: string) {
	const [row] = await db.select().from(billingSubscriptionsTable).where(eq(billingSubscriptionsTable.id, subscriptionId)).limit(1);
	if (!row) throw new Error("Stripe subscription not found");
	return { id: row.id, status: row.status, cancelAtPeriodEnd: row.cancelAtPeriodEnd, currentPeriodEnd: row.currentPeriodEnd, cycle: "monthly" as const, hasDiscount: false };
}

/** Called from the Stripe sync: a migrating user's Stripe subscription has ended. */
export async function completeMigrationForEndedStripe(stripeSubscriptionId: string) {
	await db
		.update(billingMigrationsTable)
		.set({ state: "complete", updatedAt: new Date() })
		.where(and(eq(billingMigrationsTable.stripeSubscriptionId, stripeSubscriptionId), eq(billingMigrationsTable.state, "stripe_cancel_scheduled")));
}

/** Whether Stripe cancellation emails for this subscription should be replaced by migration copy. */
export async function isMigratingStripeSubscription(stripeSubscriptionId: string) {
	const [row] = await db
		.select({ id: billingMigrationsTable.id })
		.from(billingMigrationsTable)
		.where(and(eq(billingMigrationsTable.stripeSubscriptionId, stripeSubscriptionId), inArray(billingMigrationsTable.state, ["creem_active", "stripe_cancel_scheduled", "complete"])))
		.limit(1);
	return Boolean(row);
}
