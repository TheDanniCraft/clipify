"use server";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";

import { validateAdminAuth } from "@actions/auth";
import { db } from "@/db/client";
import { billingMigrationSettingsTable, billingMigrationsTable, billingSubscriptionItemsTable, billingSubscriptionsTable, usersTable } from "@/db/schema";
import { writeAuditEvent } from "@/auth/audit";
import { withSensitiveActionResult } from "@/auth/recent-auth";
import { RECENT_AUTH_MAX_AGE_MS } from "@/server/account-lifecycle/service";
import { getMigrationSettings } from "@/server/billing-migration/settings";
import { countCutoffTargets } from "@/server/billing-migration/jobs";
import { BillingProduct } from "@types";
import { CUTOFF_CONFIRMATION } from "@lib/billingMigration";

async function requireAdminActor() {
	const user = await validateAdminAuth(true);
	if (!user) throw new Error("UNAUTHORIZED");
	const { getAuthActorContext } = await import("@/auth/session");
	const actor = await getAuthActorContext();
	if (!actor) throw new Error("UNAUTHORIZED");
	return actor;
}

function serializeSettings(settings: Awaited<ReturnType<typeof getMigrationSettings>>) {
	return { ...settings, opensAt: settings.opensAt?.toISOString() ?? null, cutoffAt: settings.cutoffAt?.toISOString() ?? null, cutoffStartedAt: settings.cutoffStartedAt?.toISOString() ?? null, cutoffCompletedAt: settings.cutoffCompletedAt?.toISOString() ?? null, updatedAt: settings.updatedAt.toISOString() };
}
export type MigrationAdminSettings = ReturnType<typeof serializeSettings>;

export type MigrationAdminOverview = {
	settings: MigrationAdminSettings;
	byState: Record<string, number>;
	stripeRemaining: number;
	stripeRenewing: number;
	upcomingCharges: Array<{ id: string; username: string; firstChargeAt: string; legacyPrice: boolean; planCycle: string }>;
	recentFailures: Array<{ id: string; username: string; state: string; lastError: string | null; updatedAt: string }>;
};

export async function getMigrationAdminOverview(): Promise<MigrationAdminOverview> {
	await requireAdminActor();
	const now = new Date();
	const settings = await getMigrationSettings();
	const [states, remaining, renewing, upcoming, failures] = await Promise.all([
		db
			.select({ state: billingMigrationsTable.state, count: sql<number>`count(*)::int` })
			.from(billingMigrationsTable)
			.groupBy(billingMigrationsTable.state),
		db
			.select({ count: sql<number>`count(distinct ${billingSubscriptionsTable.id})::int` })
			.from(billingSubscriptionsTable)
			.innerJoin(billingSubscriptionItemsTable, eq(billingSubscriptionItemsTable.subscriptionId, billingSubscriptionsTable.id))
			.where(and(eq(billingSubscriptionsTable.provider, "stripe"), eq(billingSubscriptionItemsTable.productKey, BillingProduct.Pro), inArray(billingSubscriptionsTable.status, ["active", "trialing", "past_due", "unpaid"]))),
		countCutoffTargets(),
		db
			.select({ id: billingMigrationsTable.id, username: usersTable.username, firstChargeAt: billingMigrationsTable.firstChargeAt, legacyPrice: billingMigrationsTable.legacyPrice, planCycle: billingMigrationsTable.planCycle })
			.from(billingMigrationsTable)
			.innerJoin(usersTable, eq(usersTable.id, billingMigrationsTable.userId))
			.where(and(inArray(billingMigrationsTable.state, ["creem_active", "stripe_cancel_scheduled", "complete"]), gte(billingMigrationsTable.firstChargeAt, now), lte(billingMigrationsTable.firstChargeAt, new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000))))
			.orderBy(billingMigrationsTable.firstChargeAt)
			.limit(50),
		db
			.select({ id: billingMigrationsTable.id, username: usersTable.username, state: billingMigrationsTable.state, lastError: billingMigrationsTable.lastError, updatedAt: billingMigrationsTable.updatedAt })
			.from(billingMigrationsTable)
			.innerJoin(usersTable, eq(usersTable.id, billingMigrationsTable.userId))
			.where(or(eq(billingMigrationsTable.state, "failed"), isNotNull(billingMigrationsTable.lastError)))
			.orderBy(desc(billingMigrationsTable.updatedAt))
			.limit(20),
	]);
	return {
		settings: serializeSettings(settings),
		byState: Object.fromEntries(states.map((row) => [row.state, row.count])),
		stripeRemaining: remaining[0]?.count ?? 0,
		stripeRenewing: renewing,
		upcomingCharges: upcoming.map((row) => ({ ...row, firstChargeAt: row.firstChargeAt!.toISOString() })),
		recentFailures: failures.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
	};
}

const settingsInput = z
	.object({
		phase: z.enum(["closed", "open", "cutoff_scheduled", "cutoff_done"]),
		opensAt: z.iso.datetime().nullable(),
		cutoffAt: z.iso.datetime().nullable(),
		bonusDaysMonthly: z.number().int().min(0).max(120),
		bonusDaysYearly: z.number().int().min(0).max(120),
		reminderOffsetsDays: z.array(z.number().int().min(1).max(120)).max(10),
		lateMigrationAllowed: z.boolean(),
		creemRolloutPercent: z.number().int().min(0).max(100),
		creemAllowlistUserIds: z.array(z.string().trim().min(1).max(64)).max(200),
	})
	.refine((value) => !value.opensAt || !value.cutoffAt || new Date(value.cutoffAt) > new Date(value.opensAt), { path: ["cutoffAt"], message: "The cutoff must be after the opening date." });

export type MigrationSettingsInput = z.input<typeof settingsInput>;
export type SaveMigrationSettingsResult = { ok: true; settings: MigrationAdminSettings } | { ok: false; code: "INVALID"; fieldErrors: Record<string, string> } | { ok: false; code: "CUTOFF_RUNNING" };

export async function saveMigrationSettings(input: MigrationSettingsInput): Promise<SaveMigrationSettingsResult> {
	const actor = await requireAdminActor();
	const parsed = settingsInput.safeParse(input);
	if (!parsed.success) return { ok: false, code: "INVALID", fieldErrors: Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? "form"), issue.message])) };
	const current = await getMigrationSettings();
	if (current.cutoffStartedAt && !current.cutoffCompletedAt && parsed.data.phase !== current.phase) return { ok: false, code: "CUTOFF_RUNNING" };
	const now = new Date();
	const values = { ...parsed.data, opensAt: parsed.data.opensAt ? new Date(parsed.data.opensAt) : null, cutoffAt: parsed.data.cutoffAt ? new Date(parsed.data.cutoffAt) : null, reminderOffsetsDays: [...new Set(parsed.data.reminderOffsetsDays)].sort((a, b) => b - a), creemAllowlistUserIds: [...new Set(parsed.data.creemAllowlistUserIds)], updatedBy: actor.authUserId, updatedAt: now };
	await db.update(billingMigrationSettingsTable).set(values).where(eq(billingMigrationSettingsTable.id, 1));
	await writeAuditEvent({ actorUserId: actor.authUserId, actorSessionId: actor.sessionId, targetType: "billing_migration_settings", targetId: "1", actionClass: "billing-migration", action: "settings.update", outcome: "success", correlationId: randomUUID(), metadata: { phase: values.phase, rolloutPercent: values.creemRolloutPercent, allowlistSize: values.creemAllowlistUserIds.length, cutoffAt: values.cutoffAt?.toISOString() ?? null }, occurredAt: now });
	return { ok: true, settings: serializeSettings(await getMigrationSettings()) };
}

export async function previewForcedCutoff() {
	await requireAdminActor();
	return { count: await countCutoffTargets() };
}

/** Starts the cutoff job. The job sets cancel_at_period_end in batches; nobody loses paid time. */
export async function startForcedCutoff(confirmation: string) {
	return withSensitiveActionResult(async () => {
		const actor = await requireAdminActor();
		const now = new Date();
		if (now.getTime() - actor.authenticatedAt.getTime() > RECENT_AUTH_MAX_AGE_MS) throw new Error("RECENT_AUTH_REQUIRED");
		if (confirmation.trim() !== CUTOFF_CONFIRMATION) return { started: false as const, code: "CONFIRMATION_MISMATCH" as const };
		const count = await countCutoffTargets();
		const [updated] = await db
			.update(billingMigrationSettingsTable)
			.set({ cutoffStartedAt: now, cutoffCompletedAt: null, phase: "cutoff_scheduled", updatedBy: actor.authUserId, updatedAt: now })
			.where(and(eq(billingMigrationSettingsTable.id, 1), sql`${billingMigrationSettingsTable.cutoffStartedAt} IS NULL OR ${billingMigrationSettingsTable.cutoffCompletedAt} IS NOT NULL`))
			.returning({ id: billingMigrationSettingsTable.id });
		await writeAuditEvent({ actorUserId: actor.authUserId, actorSessionId: actor.sessionId, targetType: "billing_migration_settings", targetId: "1", actionClass: "billing-migration", action: "cutoff.start", outcome: updated ? "success" : "denied", reason: updated ? undefined : "already_running", correlationId: randomUUID(), metadata: { targets: count }, occurredAt: now });
		if (!updated) return { started: false as const, code: "ALREADY_RUNNING" as const };
		return { started: true as const, count };
	});
}
