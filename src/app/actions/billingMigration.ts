"use server";

import { validateAuth } from "@actions/auth";
import { getBaseUrl } from "@actions/utils";
import { tryRateLimit } from "@actions/rateLimit";
import { getMigrationView, startMigration as startMigrationService, type MigrationView, type StartMigrationResult } from "@/server/billing-migration/service";

export type { MigrationOfferView, MigrationStage, MigrationView } from "@/server/billing-migration/service";

async function migrationOwner() {
	const user = await validateAuth(false);
	if (!user || user.adminView?.active) return null;
	return user;
}

export async function getMigrationState(): Promise<{ ok: true; view: MigrationView } | { ok: false; code: "UNAUTHORIZED" | "UNAVAILABLE" }> {
	const user = await migrationOwner();
	if (!user) return { ok: false, code: "UNAUTHORIZED" };
	try {
		return { ok: true, view: await getMigrationView(user.id) };
	} catch {
		return { ok: false, code: "UNAVAILABLE" };
	}
}

export async function startMigration(cycle?: "monthly" | "yearly"): Promise<StartMigrationResult | { ok: false; code: "UNAUTHORIZED" | "RATE_LIMITED" }> {
	const user = await migrationOwner();
	if (!user) return { ok: false, code: "UNAUTHORIZED" };
	const limit = await tryRateLimit({ key: "billing-migration-start", points: 10, duration: 600, identifier: user.id });
	if (!limit.success) return { ok: false, code: "RATE_LIMITED" };
	const successUrl = new URL("/dashboard/settings/migration?checkout=success", await getBaseUrl()).toString();
	return startMigrationService({ id: user.id, email: user.email }, successUrl, new Date(), { cycle: cycle === "yearly" ? "yearly" : undefined });
}
