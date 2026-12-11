export type MigrationCycle = "monthly" | "yearly";
export type MigrationTier = "legacy_bonus" | "new_price" | "past_due_bonus";
export type MigrationStripeAction = "cancel_at_period_end" | "cancel_now" | "none";
export type MigrationPhase = "closed" | "open" | "cutoff_scheduled" | "cutoff_done";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const CREEM_MAX_TRIAL_DAYS = 400;
export const RENEWAL_GUARD_MS = 48 * 60 * 60 * 1000;

export type StripeSubscriptionState = {
	id: string;
	status: string;
	cancelAtPeriodEnd: boolean;
	currentPeriodEnd: Date | null;
	cycle: MigrationCycle;
	hasDiscount: boolean;
};

export type MigrationWindowSettings = {
	phase: MigrationPhase;
	opensAt: Date | null;
	cutoffAt: Date | null;
	bonusDaysMonthly: number;
	bonusDaysYearly: number;
	lateMigrationAllowed: boolean;
};

export type MigrationOffer = {
	kind: "offer";
	tier: MigrationTier;
	legacyPrice: boolean;
	stripeAction: MigrationStripeAction;
	cycle: MigrationCycle;
	stripeSubscriptionId: string;
	stripePeriodEnd: Date | null;
	remainingDays: number;
	bonusDays: number;
	trialDays: number;
	firstChargeAt: Date;
	/** Set when Stripe renews too soon to migrate safely; the user can migrate after the renewal. */
	blockedUntil: Date | null;
};

export type MigrationIneligible = { kind: "ineligible"; reason: "no_subscription" | "window_closed" | "discount" | "trial_too_long" };

export const ENTITLED_STRIPE_STATUSES = ["active", "trialing", "past_due", "unpaid"];
const OVERDUE = ["past_due", "unpaid"];

export function isMigrationWindowOpen(settings: Pick<MigrationWindowSettings, "phase" | "opensAt" | "cutoffAt">, now: Date) {
	if (settings.phase !== "open" && settings.phase !== "cutoff_scheduled") return false;
	if (settings.opensAt && now < settings.opensAt) return false;
	return !settings.cutoffAt || now < settings.cutoffAt;
}

export function remainingPaidDays(periodEnd: Date | null, now: Date) {
	if (!periodEnd) return 0;
	return Math.max(1, Math.ceil((periodEnd.getTime() - now.getTime()) / DAY_MS));
}

/**
 * Decides what a Stripe subscriber is offered on the migration page. The decision is recorded on the
 * migration row when the checkout is created, so a later settings change never alters a started migration.
 */
export function decideMigrationOffer(stripe: StripeSubscriptionState | null, settings: MigrationWindowSettings, now: Date, options: { forceWindowOpen?: boolean; cycle?: MigrationCycle } = {}): MigrationOffer | MigrationIneligible {
	if (!stripe || !ENTITLED_STRIPE_STATUSES.includes(stripe.status)) return { kind: "ineligible", reason: "no_subscription" };
	if (stripe.hasDiscount) return { kind: "ineligible", reason: "discount" };
	const windowOpen = options.forceWindowOpen || isMigrationWindowOpen(settings, now);
	const afterCutoff = settings.phase === "cutoff_done" || (settings.cutoffAt !== null && now >= settings.cutoffAt);
	if (!windowOpen && !(afterCutoff && settings.lateMigrationAllowed)) return { kind: "ineligible", reason: "window_closed" };

	// Monthly subscribers may switch to yearly when they move; yearly never moves down to monthly.
	const cycle: MigrationCycle = stripe.cycle === "monthly" && options.cycle === "yearly" ? "yearly" : stripe.cycle;
	const configuredBonus = cycle === "yearly" ? settings.bonusDaysYearly : settings.bonusDaysMonthly;
	const overdue = OVERDUE.includes(stripe.status);
	let tier: MigrationTier;
	let stripeAction: MigrationStripeAction;
	let remainingDays: number;
	let bonusDays: number;
	if (overdue) {
		// No paid days remain, and a late Stripe retry must not charge a user who moved to Creem.
		tier = windowOpen ? "past_due_bonus" : "new_price";
		stripeAction = "cancel_now";
		remainingDays = 0;
		bonusDays = windowOpen ? configuredBonus : 0;
	} else if (windowOpen && !stripe.cancelAtPeriodEnd) {
		tier = "legacy_bonus";
		stripeAction = "cancel_at_period_end";
		remainingDays = remainingPaidDays(stripe.currentPeriodEnd, now);
		bonusDays = configuredBonus;
	} else {
		tier = "new_price";
		stripeAction = stripe.cancelAtPeriodEnd ? "none" : "cancel_at_period_end";
		remainingDays = remainingPaidDays(stripe.currentPeriodEnd, now);
		bonusDays = 0;
	}

	const trialDays = remainingDays + bonusDays;
	if (trialDays > CREEM_MAX_TRIAL_DAYS) return { kind: "ineligible", reason: "trial_too_long" };
	const renewsSoon = !overdue && !stripe.cancelAtPeriodEnd && stripe.currentPeriodEnd !== null && stripe.currentPeriodEnd.getTime() - now.getTime() < RENEWAL_GUARD_MS;
	return {
		kind: "offer",
		tier,
		legacyPrice: tier !== "new_price",
		stripeAction,
		cycle,
		stripeSubscriptionId: stripe.id,
		stripePeriodEnd: stripe.currentPeriodEnd,
		remainingDays,
		bonusDays,
		trialDays,
		firstChargeAt: new Date(now.getTime() + trialDays * DAY_MS),
		blockedUntil: renewsSoon ? new Date(stripe.currentPeriodEnd!.getTime() + 60 * 60 * 1000) : null,
	};
}

/** Picks the Stripe action at Creem trial start from the subscription's status at that moment, not at checkout time. */
export function stripeActionForCurrentStatus(stripe: { status: string; cancelAtPeriodEnd: boolean }): MigrationStripeAction {
	if (OVERDUE.includes(stripe.status)) return "cancel_now";
	if (["active", "trialing"].includes(stripe.status) && !stripe.cancelAtPeriodEnd) return "cancel_at_period_end";
	return "none";
}

/** Stable rollout bucket so a user does not flip between providers across requests. */
export function rolloutBucket(userId: string) {
	let hash = 2166136261;
	for (let index = 0; index < userId.length; index += 1) {
		hash ^= userId.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) % 100;
}

export function isUserOnCreem(userId: string, settings: { creemRolloutPercent: number; creemAllowlistUserIds: string[] }) {
	return settings.creemAllowlistUserIds.includes(userId) || rolloutBucket(userId) < settings.creemRolloutPercent;
}

export function reminderDaysBeforeCutoff(cutoffAt: Date, offsets: number[], now: Date) {
	const daysLeft = Math.ceil((cutoffAt.getTime() - now.getTime()) / DAY_MS);
	return offsets.includes(daysLeft) ? daysLeft : null;
}
export const CUTOFF_CONFIRMATION = "CANCEL STRIPE";
