/** @jest-environment node */
const findMigrationForCreem = jest.fn();
const recordMigrationCheckoutCompleted = jest.fn();
const applyMigrationOnCreemStart = jest.fn();
const syncCreemSubscription = jest.fn();
const getCreemSubscription = jest.fn();
const queueProPaymentEmail = jest.fn();
const queueBillingMigrationEmail = jest.fn();
const recordProductOutcome = jest.fn();
const updateWhere = jest.fn();
const markGiftPaid = jest.fn();
const recordCardGift = jest.fn();
const takeBackRefundedGift = jest.fn();
jest.mock("@/server/gifts", () => ({ markGiftPaid: (...a: unknown[]) => markGiftPaid(...a), recordCardGift: (...a: unknown[]) => recordCardGift(...a), takeBackRefundedGift: (...a: unknown[]) => takeBackRefundedGift(...a) }));

jest.mock("@/server/billing-migration/service", () => ({ findMigrationForCreem: (...a: unknown[]) => findMigrationForCreem(...a), recordMigrationCheckoutCompleted: (...a: unknown[]) => recordMigrationCheckoutCompleted(...a), applyMigrationOnCreemStart: (...a: unknown[]) => applyMigrationOnCreemStart(...a) }));
jest.mock("@/server/creem/sync", () => ({ ...jest.requireActual("@/server/creem/sync"), syncCreemSubscription: (...a: unknown[]) => syncCreemSubscription(...a) }));
jest.mock("@/server/creem/client", () => ({ ...jest.requireActual("@/server/creem/client"), getCreemSubscription: (...a: unknown[]) => getCreemSubscription(...a) }));
jest.mock("@/server/notifications/pro-events", () => ({ queueProPaymentEmail: (...a: unknown[]) => queueProPaymentEmail(...a), queuePaymentRecoveryEnded: jest.fn() }));
jest.mock("@/server/notifications/billing-migration-events", () => ({ queueBillingMigrationEmail: (...a: unknown[]) => queueBillingMigrationEmail(...a) }));
jest.mock("@/server/notifications/benefit-events", () => ({ queueCancellationEmail: jest.fn(), queueSubscriptionCancellationReminders: jest.fn() }));
jest.mock("@/server/product-outcomes", () => ({ recordProductOutcome: (...a: unknown[]) => recordProductOutcome(...a) }));
jest.mock("@/server/billing", () => ({ recomputeBillingEntitlements: jest.fn() }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemProductKey: jest.fn() }));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: jest.fn() }));
jest.mock("@/db/client", () => ({
	db: {
		update: () => ({ set: () => ({ where: (...a: unknown[]) => updateWhere(...a) }) }),
		transaction: async (operation: (tx: object) => unknown) => operation({}),
		select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ id: "user-1" }] }) }) }),
	},
}));

import { processCreemEvent } from "@/server/creem/webhook";
import type { WebhookEventEntity } from "creem/models/components";

type Known = Exclude<WebhookEventEntity, { eventType: "UNKNOWN" }>;
const migration = { id: "6f1c3c8e-0000-4000-8000-000000000001", userId: "user-1", state: "checkout_completed" };
const trialEnd = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);

function subscription(status: string, extra: Record<string, unknown> = {}) {
	return { id: "sub_c1", status, customer: { id: "cust_1" }, product: { id: "prod_1", externalId: "clipify_pro_monthly", billingPeriod: "every-month", price: 299, currency: "EUR" }, currentPeriodEndDate: trialEnd, metadata: { userId: "user-1", migrationId: migration.id }, ...extra };
}
function event(eventType: string, object: unknown): Known {
	return { id: `evt_${eventType}`, eventType, createdAt: Date.now(), object } as unknown as Known;
}

describe("Creem event handling", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		syncCreemSubscription.mockResolvedValue({ userId: "user-1", ignoredAsStale: false, product: { product: "pro" }, previousStatus: "trialing", status: "active" });
		findMigrationForCreem.mockResolvedValue(migration);
	});

	it("starts the Stripe side of a migration when the Creem trial begins and schedules first-charge reminders", async () => {
		await processCreemEvent(event("subscription.trialing", subscription("trialing")));
		expect(syncCreemSubscription).toHaveBeenCalledWith(expect.objectContaining({ id: "sub_c1", status: "trialing" }), expect.any(Number), "user-1");
		expect(applyMigrationOnCreemStart).toHaveBeenCalledWith(migration, { creemSubscriptionId: "sub_c1", creemCustomerId: "cust_1" });
		expect(queueBillingMigrationEmail).toHaveBeenCalledWith(expect.objectContaining({ event: "first-charge", daysLeft: 7 }), expect.stringContaining("first-charge:sub_c1:7"), expect.any(Date));
		expect(queueBillingMigrationEmail).toHaveBeenCalledWith(expect.objectContaining({ event: "first-charge", daysLeft: 1 }), expect.stringContaining("first-charge:sub_c1:1"), expect.any(Date));
	});

	it("never touches Stripe when the Creem subscription is cancelled", async () => {
		await processCreemEvent(event("subscription.canceled", subscription("canceled")));
		expect(syncCreemSubscription).toHaveBeenCalled();
		expect(applyMigrationOnCreemStart).not.toHaveBeenCalled();
	});

	it("records a failed first charge for a migrated user", async () => {
		await processCreemEvent(event("subscription.past_due", subscription("past_due")));
		expect(queueBillingMigrationEmail).toHaveBeenCalledWith(expect.objectContaining({ event: "first-charge-failed" }), "billing-migration:first-charge-failed:sub_c1");
		expect(recordProductOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "payment_failed" }));
	});

	it("treats a migrated user's first Creem charge as a renewal", async () => {
		await processCreemEvent(event("subscription.paid", subscription("active", { lastTransactionId: "tran_1", lastTransaction: { id: "tran_1", amount: 200, amountPaid: 200, currency: "EUR" } })));
		expect(queueProPaymentEmail).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: "tran_1", amountPaid: 200, billingReason: "subscription_cycle" }), expect.anything());
	});

	it("treats a new subscriber's first charge as a new subscription", async () => {
		findMigrationForCreem.mockResolvedValue(null);
		syncCreemSubscription.mockResolvedValue({ userId: "user-1", ignoredAsStale: false, product: { product: "pro" }, previousStatus: null, status: "active" });
		await processCreemEvent(event("subscription.paid", subscription("active", { metadata: { userId: "user-1" }, lastTransactionId: "tran_2", lastTransaction: { id: "tran_2", amount: 299, amountPaid: 299, currency: "EUR" } })));
		expect(queueProPaymentEmail).toHaveBeenCalledWith(expect.objectContaining({ billingReason: "subscription_create" }), expect.anything());
		expect(applyMigrationOnCreemStart).not.toHaveBeenCalled();
	});

	it("links the checkout to the migration and reads the subscription when the payload only has its ID", async () => {
		getCreemSubscription.mockResolvedValue(subscription("trialing", { metadata: {} }));
		await processCreemEvent(event("checkout.completed", { id: "ch_1", requestId: "migration_x", subscription: "sub_c1", customer: "cust_1", metadata: { userId: "user-1", migrationId: migration.id } }));
		expect(recordMigrationCheckoutCompleted).toHaveBeenCalledWith(migration, { creemSubscriptionId: "sub_c1", creemCustomerId: "cust_1", checkoutId: "ch_1" });
		expect(getCreemSubscription).toHaveBeenCalledWith("sub_c1");
		expect(syncCreemSubscription).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ migrationId: migration.id }) }), expect.any(Number), "user-1");
	});

	it("marks a bought gift as paid without touching subscriptions", async () => {
		await processCreemEvent(event("checkout.completed", { id: "ch_1", order: { id: "ord_1" }, metadata: { product: "pro_gift", giftId: "gift-1", userId: "user-1" } }));
		expect(markGiftPaid).toHaveBeenCalledWith({ giftId: "gift-1", checkoutId: "ch_1", orderId: "ord_1" }, expect.any(Date));
		expect(syncCreemSubscription).not.toHaveBeenCalled();
	});

	it("counts a card gift after its subscription is saved", async () => {
		findMigrationForCreem.mockResolvedValue(null);
		await processCreemEvent(event("checkout.completed", { id: "ch_2", customer: "cust_1", subscription: subscription("trialing"), metadata: { cardGiftId: "gift-2", userId: "user-1" } }));
		expect(syncCreemSubscription).toHaveBeenCalled();
		expect(recordCardGift).toHaveBeenCalledWith("gift-2", "user-1", expect.any(Date));
	});

	it.each([
		[299, true],
		[100, false],
	])("takes a gift back only after a full refund (%i cents)", async (refundAmount, isFull) => {
		await processCreemEvent(event("refund.created", { id: "ref_1", refundAmount, order: "ord_1", transaction: { amount: 299, amountPaid: 299 } }));
		expect(takeBackRefundedGift).toHaveBeenCalledWith({ checkoutId: null, orderId: "ord_1", isFull });
	});
});
