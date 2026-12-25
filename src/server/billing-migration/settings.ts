import "server-only";

import { eq } from "drizzle-orm";

import { db, type QueryClient } from "@/db/client";
import { billingMigrationSettingsTable } from "@/db/schema";
import { isUserOnCreem } from "@lib/billingMigration";

export type MigrationSettings = typeof billingMigrationSettingsTable.$inferSelect;

export async function getMigrationSettings(client: QueryClient = db): Promise<MigrationSettings> {
	const [existing] = await client.select().from(billingMigrationSettingsTable).where(eq(billingMigrationSettingsTable.id, 1)).limit(1);
	if (existing) return existing;
	await client.insert(billingMigrationSettingsTable).values({ id: 1 }).onConflictDoNothing({ target: billingMigrationSettingsTable.id });
	const [created] = await client.select().from(billingMigrationSettingsTable).where(eq(billingMigrationSettingsTable.id, 1)).limit(1);
	return created!;
}

export function isCreemCheckoutEnabled() {
	return Boolean(process.env.CREEM_API_KEY) || (process.env.APP_ENV === "test" && process.env.E2E_TEST_MODE === "true");
}

/** New checkouts go through Creem for allowlisted users and the rollout percentage; everyone else stays on Stripe until rollout reaches 100. */
export async function usesCreemCheckout(userId: string, settings?: MigrationSettings) {
	if (!isCreemCheckoutEnabled()) return false;
	const current = settings ?? (await getMigrationSettings());
	return isUserOnCreem(userId, current);
}

/** Allowlisted users see the migration page before it opens, for the dark launch. */
export function isAllowlisted(userId: string, settings: MigrationSettings) {
	return settings.creemAllowlistUserIds.includes(userId);
}
