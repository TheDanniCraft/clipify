import "server-only";
import { trackCommittedCreatorOutcome } from "./umami";
import { resolveBaseUrl } from "@/app/lib/baseUrl";
import { createHash } from "node:crypto";
import { db, type QueryClient } from "@/db/client";
import { auditEventsTable } from "@/db/schema";
import { eq } from "drizzle-orm";

type Outcome = "creator_created" | "trial_granted" | "checkout_created" | "first_playback" | "playback_day" | "payment_verified" | "payment_failed" | "refund_succeeded" | "runner_output_streaming";

/** A deterministic UUID makes transaction retries and duplicate webhook deliveries one outcome. */
function productOutcomeId(outcome: Outcome, creatorId: string, key: string) {
	const hash = createHash("sha256")
		.update(JSON.stringify([resolveBaseUrl().origin, outcome, creatorId, key]))
		.digest("hex");
	return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/** One primary-key read: whether a creator already reached an outcome such as their first playback. */
export async function hasProductOutcome(outcome: Outcome, creatorId: string, key: string, client: QueryClient = db) {
	const rows = await client
		.select({ id: auditEventsTable.id })
		.from(auditEventsTable)
		.where(eq(auditEventsTable.id, productOutcomeId(outcome, creatorId, key)))
		.limit(1);
	return rows.length > 0;
}

/** Activation is reported per sign-up source; creators from before source tracking are unknown. */
async function signupSourceOf(creatorId: string, client: QueryClient) {
	const [signup] = await client
		.select({ metadata: auditEventsTable.metadata })
		.from(auditEventsTable)
		.where(eq(auditEventsTable.id, productOutcomeId("creator_created", creatorId, "signup")))
		.limit(1);
	const metadata = (signup?.metadata ?? {}) as { signupSource?: unknown; signupClient?: unknown };
	return { signupSource: typeof metadata.signupSource === "string" ? metadata.signupSource : "unknown", ...(typeof metadata.signupClient === "string" ? { signupClient: metadata.signupClient } : {}) };
}

export async function recordProductOutcome(input: { outcome: Outcome; creatorId: string; key: string; occurredAt?: Date; metadata?: { amountMinor?: number; currency?: string; billingReason?: string; cycle?: string; source?: string; feature?: string; signupSource?: "web" | "connected_app" | "unknown"; signupClient?: string } }, client: QueryClient = db) {
	const deployment = resolveBaseUrl().origin;
	const id = productOutcomeId(input.outcome, input.creatorId, input.key);
	const result = await client
		.insert(auditEventsTable)
		.values({
			id,
			occurredAt: input.occurredAt ?? new Date(),
			targetType: "creator",
			targetId: input.creatorId,
			action: `product:${input.outcome}`,
			outcome: "success",
			correlationId: id,
			metadata: { ...input.metadata, deployment },
		})
		.onConflictDoNothing({ target: auditEventsTable.id });
	const data = {
		...input.metadata,
		...(input.metadata?.amountMinor !== undefined ? { [input.outcome === "payment_verified" ? "revenue" : "refund_amount"]: input.metadata.amountMinor / 100, currency: input.metadata.currency?.toUpperCase() } : {}),
	};
	if (result?.rowCount) {
		trackCommittedCreatorOutcome(input.creatorId, id, input.outcome, input.outcome === "first_playback" ? { ...data, ...(await signupSourceOf(input.creatorId, client)) } : data);
		if (input.outcome === "payment_verified" && input.metadata?.billingReason === "subscription_create") trackCommittedCreatorOutcome(input.creatorId, id, "pro_activated", { plan: "pro", access_source: "billing", is_paying: true, feature: input.metadata.feature });
	}
}
