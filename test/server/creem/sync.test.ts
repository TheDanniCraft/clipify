/** @jest-environment node */
jest.mock("@/db/client", () => ({ db: {} }));
jest.mock("@/server/billing", () => ({ recomputeBillingEntitlements: jest.fn() }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemProductKey: jest.fn() }));
jest.mock("@/server/notifications/benefit-events", () => ({ queueCancellationEmail: jest.fn(), queueSubscriptionCancellationReminders: jest.fn() }));
jest.mock("@/server/notifications/pro-events", () => ({ queuePaymentRecoveryEnded: jest.fn() }));

import { normalizeCreemStatus, snapshotCreemSubscription } from "@/server/creem/sync";

describe("Creem status normaliser", () => {
	it("keeps entitled statuses as they are", () => {
		for (const status of ["active", "trialing", "past_due"]) expect(normalizeCreemStatus(status, null)).toEqual({ status, cancelAtPeriodEnd: false });
	});

	it("treats scheduled_cancel like Stripe's cancel at period end and keeps a trial a trial", () => {
		expect(normalizeCreemStatus("scheduled_cancel", "active")).toEqual({ status: "active", cancelAtPeriodEnd: true });
		expect(normalizeCreemStatus("scheduled_cancel", "trialing")).toEqual({ status: "trialing", cancelAtPeriodEnd: true });
	});

	it("maps canceled and the late expired event to canceled", () => {
		expect(normalizeCreemStatus("canceled", "active")).toEqual({ status: "canceled", cancelAtPeriodEnd: false });
		expect(normalizeCreemStatus("expired", "canceled")).toEqual({ status: "canceled", cancelAtPeriodEnd: false });
	});

	it("never grants access for a status it does not know", () => {
		expect(normalizeCreemStatus("something_new", "active")).toEqual({ status: "incomplete", cancelAtPeriodEnd: false });
		expect(normalizeCreemStatus("paused", "active")).toEqual({ status: "paused", cancelAtPeriodEnd: false });
	});
});

describe("Creem subscription snapshot", () => {
	const base = { id: "sub_c1", status: "trialing", customer: { id: "cust_1" }, product: { id: "prod_1", externalId: "clipify_pro_monthly_legacy", billingPeriod: "every-month", price: 200, currency: "EUR" }, metadata: { userId: "user-1" } };

	it("uses the trial end as the period end", () => {
		const end = new Date("2027-02-10T00:00:00Z");
		expect(snapshotCreemSubscription({ ...base, currentPeriodEndDate: end })).toMatchObject({ id: "sub_c1", customerId: "cust_1", currentPeriodEnd: end, metadata: { userId: "user-1" } });
	});

	it("falls back to the next charge date and accepts plain IDs", () => {
		const next = new Date("2027-02-11T00:00:00Z");
		expect(snapshotCreemSubscription({ ...base, customer: "cust_2", product: "prod_2", nextTransactionDate: next })).toMatchObject({ customerId: "cust_2", product: { id: "prod_2" }, currentPeriodEnd: next });
	});

	it("refuses a subscription without a customer", () => {
		expect(() => snapshotCreemSubscription({ ...base, customer: "" })).toThrow("has no customer");
	});
});
