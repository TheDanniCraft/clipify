/** @jest-environment node */
import { CREEM_MAX_TRIAL_DAYS, DAY_MS, decideMigrationOffer, isMigrationWindowOpen, isUserOnCreem, reminderDaysBeforeCutoff, remainingPaidDays, rolloutBucket, stripeActionForCurrentStatus, type MigrationWindowSettings, type StripeSubscriptionState } from "@lib/billingMigration";

const now = new Date("2027-01-10T12:00:00.000Z");
const open: MigrationWindowSettings = { phase: "open", opensAt: new Date("2027-01-01T00:00:00Z"), cutoffAt: new Date("2027-03-01T00:00:00Z"), bonusDaysMonthly: 30, bonusDaysYearly: 30, lateMigrationAllowed: true };
const stripe = (overrides: Partial<StripeSubscriptionState> = {}): StripeSubscriptionState => ({ id: "sub_1", status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: new Date(now.getTime() + 10 * DAY_MS), cycle: "monthly", hasDiscount: false, ...overrides });

describe("billing migration offer", () => {
	it("gives active renewing subscribers the legacy price, their paid days and the bonus", () => {
		const offer = decideMigrationOffer(stripe(), open, now);
		expect(offer).toMatchObject({ kind: "offer", tier: "legacy_bonus", legacyPrice: true, stripeAction: "cancel_at_period_end", remainingDays: 10, bonusDays: 30, trialDays: 40, blockedUntil: null });
		if (offer.kind === "offer") expect(offer.firstChargeAt.toISOString()).toBe(new Date(now.getTime() + 40 * DAY_MS).toISOString());
	});

	it("rounds partial paid days up and never offers fewer than one", () => {
		expect(remainingPaidDays(new Date(now.getTime() + 2.1 * DAY_MS), now)).toBe(3);
		expect(remainingPaidDays(new Date(now.getTime() - DAY_MS), now)).toBe(1);
		expect(remainingPaidDays(null, now)).toBe(0);
	});

	it("uses the yearly bonus for yearly plans", () => {
		const offer = decideMigrationOffer(stripe({ cycle: "yearly", currentPeriodEnd: new Date(now.getTime() + 100 * DAY_MS) }), { ...open, bonusDaysYearly: 45 }, now);
		expect(offer).toMatchObject({ kind: "offer", cycle: "yearly", bonusDays: 45, trialDays: 145 });
	});

	it("lets monthly subscribers switch to yearly, keeping their paid days and getting the yearly bonus", () => {
		const offer = decideMigrationOffer(stripe(), { ...open, bonusDaysYearly: 45 }, now, { cycle: "yearly" });
		expect(offer).toMatchObject({ kind: "offer", cycle: "yearly", legacyPrice: true, remainingDays: 10, bonusDays: 45, trialDays: 55 });
	});

	it("never moves yearly subscribers to monthly", () => {
		const offer = decideMigrationOffer(stripe({ cycle: "yearly", currentPeriodEnd: new Date(now.getTime() + 100 * DAY_MS) }), open, now, { cycle: "monthly" });
		expect(offer).toMatchObject({ kind: "offer", cycle: "yearly" });
	});

	it("gives already cancelling subscribers the new price without a bonus and leaves Stripe alone", () => {
		expect(decideMigrationOffer(stripe({ cancelAtPeriodEnd: true }), open, now)).toMatchObject({ kind: "offer", tier: "new_price", legacyPrice: false, stripeAction: "none", bonusDays: 0, trialDays: 10 });
	});

	it("gives past due subscribers the legacy price and only the bonus, and cancels Stripe immediately", () => {
		expect(decideMigrationOffer(stripe({ status: "past_due" }), open, now)).toMatchObject({ kind: "offer", tier: "past_due_bonus", legacyPrice: true, stripeAction: "cancel_now", remainingDays: 0, trialDays: 30, blockedUntil: null });
		expect(decideMigrationOffer(stripe({ status: "unpaid" }), open, now)).toMatchObject({ tier: "past_due_bonus" });
	});

	it("offers late movers the new price without a bonus after the cutoff", () => {
		const after = new Date("2027-03-05T00:00:00Z");
		const late = decideMigrationOffer(stripe({ currentPeriodEnd: new Date(after.getTime() + 5 * DAY_MS) }), open, after);
		expect(late).toMatchObject({ kind: "offer", tier: "new_price", bonusDays: 0, trialDays: 5, stripeAction: "cancel_at_period_end" });
		expect(decideMigrationOffer(stripe({ status: "past_due" }), open, after)).toMatchObject({ tier: "new_price", trialDays: 0, stripeAction: "cancel_now" });
		expect(decideMigrationOffer(stripe(), { ...open, lateMigrationAllowed: false }, after)).toEqual({ kind: "ineligible", reason: "window_closed" });
	});

	it("is closed before launch unless the user is allowlisted", () => {
		const closed = { ...open, phase: "closed" as const };
		expect(decideMigrationOffer(stripe(), closed, now)).toEqual({ kind: "ineligible", reason: "window_closed" });
		expect(decideMigrationOffer(stripe(), closed, now, { forceWindowOpen: true })).toMatchObject({ kind: "offer", tier: "legacy_bonus" });
		expect(isMigrationWindowOpen({ ...open, opensAt: new Date(now.getTime() + DAY_MS) }, now)).toBe(false);
		expect(isMigrationWindowOpen({ ...open, phase: "cutoff_scheduled" }, now)).toBe(true);
	});

	it("blocks moving when Stripe renews within 48 hours, but not for cancelling or overdue subscriptions", () => {
		const soon = stripe({ currentPeriodEnd: new Date(now.getTime() + 30 * 60 * 60 * 1000) });
		const offer = decideMigrationOffer(soon, open, now);
		expect(offer.kind === "offer" && offer.blockedUntil).toBeTruthy();
		expect(decideMigrationOffer({ ...soon, cancelAtPeriodEnd: true }, open, now)).toMatchObject({ blockedUntil: null });
	});

	it("refuses trials beyond Creem's 400 day cap and discounted subscriptions", () => {
		const long = stripe({ cycle: "yearly", currentPeriodEnd: new Date(now.getTime() + (CREEM_MAX_TRIAL_DAYS - 10) * DAY_MS) });
		expect(decideMigrationOffer(long, open, now)).toEqual({ kind: "ineligible", reason: "trial_too_long" });
		expect(decideMigrationOffer(stripe({ hasDiscount: true }), open, now)).toEqual({ kind: "ineligible", reason: "discount" });
	});

	it("is not a migration without an entitled Stripe subscription", () => {
		expect(decideMigrationOffer(null, open, now)).toEqual({ kind: "ineligible", reason: "no_subscription" });
		expect(decideMigrationOffer(stripe({ status: "canceled" }), open, now)).toEqual({ kind: "ineligible", reason: "no_subscription" });
	});
});

describe("Stripe action at Creem trial start", () => {
	it("follows the subscription's current status", () => {
		expect(stripeActionForCurrentStatus({ status: "active", cancelAtPeriodEnd: false })).toBe("cancel_at_period_end");
		expect(stripeActionForCurrentStatus({ status: "active", cancelAtPeriodEnd: true })).toBe("none");
		expect(stripeActionForCurrentStatus({ status: "past_due", cancelAtPeriodEnd: false })).toBe("cancel_now");
		expect(stripeActionForCurrentStatus({ status: "canceled", cancelAtPeriodEnd: false })).toBe("none");
	});
});

describe("rollout and reminders", () => {
	it("buckets users stably and honours the allowlist", () => {
		expect(rolloutBucket("user-1")).toBe(rolloutBucket("user-1"));
		expect(rolloutBucket("user-1")).toBeGreaterThanOrEqual(0);
		expect(rolloutBucket("user-1")).toBeLessThan(100);
		expect(isUserOnCreem("user-1", { creemRolloutPercent: 0, creemAllowlistUserIds: ["user-1"] })).toBe(true);
		expect(isUserOnCreem("user-1", { creemRolloutPercent: 0, creemAllowlistUserIds: [] })).toBe(false);
		expect(isUserOnCreem("user-1", { creemRolloutPercent: 100, creemAllowlistUserIds: [] })).toBe(true);
	});

	it("matches reminder offsets by whole days before the cutoff", () => {
		const cutoff = new Date("2027-03-01T00:00:00Z");
		expect(reminderDaysBeforeCutoff(cutoff, [30, 14, 7, 3, 1], new Date(cutoff.getTime() - 7 * DAY_MS))).toBe(7);
		expect(reminderDaysBeforeCutoff(cutoff, [30, 14, 7, 3, 1], new Date(cutoff.getTime() - 6.5 * DAY_MS))).toBe(7);
		expect(reminderDaysBeforeCutoff(cutoff, [30, 14, 7, 3, 1], new Date(cutoff.getTime() - 5 * DAY_MS))).toBeNull();
	});
});
