/** @jest-environment node */
jest.mock("@/server/product-outcomes", () => ({ recordProductOutcome: jest.fn().mockResolvedValue(undefined) }));

const queueProPayment = jest.fn();
jest.mock("@/server/notifications/pro-events", () => ({ queueProPaymentEmail: (...args: unknown[]) => queueProPayment(...args) }));
jest.mock("@/server/billingCatalog", () => ({ resolveBillingProductForPrice: async (price: any) => price.metadata.key }));
const headersMock = jest.fn();
const getStripe = jest.fn();
const syncStripeSubscription = jest.fn();
const syncAgencyStripeSubscription = jest.fn();
const findEvent = jest.fn();
const refundOwners = jest.fn();
const insertValues = jest.fn();
const insertReturning = jest.fn();
const updateWhere = jest.fn();

const updateBuilder = {
	set: jest.fn(),
	where: () => updateBuilder,
	returning: () => updateWhere(),
};
type InsertBuilder = {
	values: (...args: unknown[]) => InsertBuilder;
	onConflictDoNothing: jest.Mock;
	returning: () => unknown;
};
const insertBuilder: InsertBuilder = {
	values: (...args: unknown[]) => {
		insertValues(...args);
		return insertBuilder;
	},
	onConflictDoNothing: jest.fn(() => insertBuilder),
	returning: () => insertReturning(),
};
updateBuilder.set.mockImplementation(() => updateBuilder);

jest.mock("next/headers", () => ({ headers: () => headersMock() }));
jest.mock("@actions/subscription", () => ({ getStripe: () => getStripe() }));
jest.mock("@/server/billing", () => ({ syncStripeSubscription: (...args: unknown[]) => syncStripeSubscription(...args) }));
jest.mock("@/server/agencies/billing-sync", () => ({ syncAgencyStripeSubscription: (...args: unknown[]) => syncAgencyStripeSubscription(...args) }));
jest.mock("@/db/client", () => ({
	db: {
		transaction: async (operation: any) => operation({}),
		select: () => ({ from: () => ({ where: () => ({ limit: refundOwners }) }) }),
		query: { billingWebhookEventsTable: { findFirst: (...args: unknown[]) => findEvent(...args) } },
		insert: jest.fn(() => insertBuilder),
		update: jest.fn(() => updateBuilder),
	},
}));

async function loadRoute(secret = "whsec_test") {
	jest.resetModules();
	process.env.STRIPE_WEBHOOK_KEY = secret;
	return import("@/app/payment/webhook/route");
}

describe("app/payment/webhook route", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		headersMock.mockResolvedValue({ get: () => "sig_header" });
		findEvent.mockResolvedValue(undefined);
		refundOwners.mockResolvedValue([{ id: "user_1" }]);
		insertValues.mockResolvedValue(undefined);
		insertReturning.mockResolvedValue([{ id: "claimed" }]);
		updateWhere.mockResolvedValue([{ id: "claimed" }]);
		syncStripeSubscription.mockResolvedValue({ userId: "user_1" });
		syncAgencyStripeSubscription.mockResolvedValue({ handled: false });
	});

	it("rejects invalid Stripe signatures", async () => {
		getStripe.mockResolvedValue({
			webhooks: {
				constructEvent: jest.fn(() => {
					throw new Error("bad signature");
				}),
			},
		});
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		expect(response.status).toBe(400);
	});

	it("accepts a signed event that Payload Bay delivers hours later, and rejects one older than three days", async () => {
		const { default: Stripe } = await import("stripe");
		const webhooks = new Stripe("sk_test_signature_window").webhooks;
		const payload = JSON.stringify({ id: "evt_late", object: "event", type: "customer.created", data: { object: {} } });
		const signedAt = (ageSeconds: number) => webhooks.generateTestHeaderString({ payload, secret: "whsec_test", timestamp: Math.floor(Date.now() / 1000) - ageSeconds });
		getStripe.mockResolvedValue({ webhooks });
		const { POST } = await loadRoute();

		headersMock.mockResolvedValue({ get: () => signedAt(6 * 60 * 60) });
		expect((await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: payload }))).status).toBe(200);

		headersMock.mockResolvedValue({ get: () => signedAt(4 * 24 * 60 * 60) });
		expect((await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: payload }))).status).toBe(400);
	});

	it("ignores unhandled events without recording them", async () => {
		getStripe.mockResolvedValue({ webhooks: { constructEvent: jest.fn(() => ({ id: "evt_1", type: "customer.created", data: { object: {} } })) } });
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		expect(response.status).toBe(200);
		expect(findEvent).not.toHaveBeenCalled();
	});

	it("retrieves and synchronizes the canonical checkout subscription", async () => {
		const subscription = { id: "sub_1", customer: "cus_1", items: { data: [] } };
		const stripe = {
			webhooks: { constructEvent: jest.fn(() => ({ id: "evt_2", type: "checkout.session.completed", data: { object: { id: "cs_1" } } })) },
			checkout: { sessions: { retrieve: jest.fn().mockResolvedValue({ id: "cs_1", client_reference_id: "user_1", subscription: "sub_1" }) } },
			subscriptions: { retrieve: jest.fn().mockResolvedValue(subscription) },
		};
		getStripe.mockResolvedValue(stripe);
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		expect(response.status).toBe(200);
		expect(syncStripeSubscription).toHaveBeenCalledWith(subscription, "user_1");
	});

	it("synchronizes subscriptions after an asynchronous checkout succeeds", async () => {
		const subscription = { id: "sub_async", customer: "cus_async", items: { data: [] } };
		const stripe = {
			webhooks: { constructEvent: jest.fn(() => ({ id: "evt_async", type: "checkout.session.async_payment_succeeded", data: { object: { id: "cs_async" } } })) },
			checkout: { sessions: { retrieve: jest.fn().mockResolvedValue({ id: "cs_async", client_reference_id: "user_async", subscription: "sub_async" }) } },
			subscriptions: { retrieve: jest.fn().mockResolvedValue(subscription) },
		};
		getStripe.mockResolvedValue(stripe);
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		expect(response.status).toBe(200);
		expect(syncStripeSubscription).toHaveBeenCalledWith(subscription, "user_async");
	});

	it("forwards the signed Stripe event timestamp for monotonic subscription updates", async () => {
		const subscription = { id: "sub_ordered", customer: "cus_ordered", items: { data: [] } };
		getStripe.mockResolvedValue({
			webhooks: { constructEvent: jest.fn(() => ({ id: "evt_ordered", type: "customer.subscription.updated", created: 1_801_046_400, data: { object: { id: "sub_ordered" } } })) },
			subscriptions: { retrieve: jest.fn().mockResolvedValue(subscription) },
		});
		const { POST } = await loadRoute();

		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));

		expect(response.status).toBe(200);
		expect(syncStripeSubscription).toHaveBeenCalledWith(subscription, null, 1_801_046_400);
	});

	it("skips already processed event ids", async () => {
		findEvent.mockResolvedValue({ id: "evt_3", status: "processed" });
		getStripe.mockResolvedValue({ webhooks: { constructEvent: jest.fn(() => ({ id: "evt_3", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } })) } });
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		await expect(response.json()).resolves.toEqual({ duplicate: true });
		expect(syncStripeSubscription).not.toHaveBeenCalled();
	});

	it("returns a retryable response while another worker holds a fresh processing lease", async () => {
		findEvent.mockResolvedValue({ id: "evt_busy", status: "processing", processingStartedAt: new Date(), retryCount: 0 });
		getStripe.mockResolvedValue({ webhooks: { constructEvent: jest.fn(() => ({ id: "evt_busy", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } })) } });
		const { POST } = await loadRoute();

		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));

		expect(response.status).toBe(503);
		expect(response.headers.get("Retry-After")).toBe("30");
		expect(syncStripeSubscription).not.toHaveBeenCalled();
	});

	it("reclaims a stale processing lease and finishes the event", async () => {
		const subscription = { id: "sub_1", customer: "cus_1", items: { data: [] } };
		findEvent.mockResolvedValue({ id: "evt_stale", status: "processing", processingStartedAt: new Date(Date.now() - 10 * 60 * 1000), retryCount: 0 });
		getStripe.mockResolvedValue({
			webhooks: { constructEvent: jest.fn(() => ({ id: "evt_stale", type: "customer.subscription.updated", data: { object: { id: "sub_1" } } })) },
			subscriptions: { retrieve: jest.fn().mockResolvedValue(subscription) },
		});
		const { POST } = await loadRoute();

		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));

		expect(response.status).toBe(200);
		expect(updateWhere).toHaveBeenCalled();
		expect(syncStripeSubscription).toHaveBeenCalledWith(subscription);
	});
	it.each([
		["invoice.paid", 100],
		["invoice.payment_failed", 100],
		["invoice.paid", 0],
	])("%s with amount %s only records verified money received", async (type, amount) => {
		const subscription = { id: "sub-1", items: { data: [{ price: { metadata: { key: "pro" } } }] } };
		const invoice = { id: "in-1", status: type === "invoice.paid" ? "paid" : "open", amount_paid: amount, currency: "eur", billing_reason: "subscription_cycle", parent: { subscription_details: { subscription: "sub-1" } } };
		getStripe.mockResolvedValue({ webhooks: { constructEvent: () => ({ id: "evt_paid", created: 1900000000, type, data: { object: invoice } }) }, subscriptions: { retrieve: async () => subscription } });
		const { POST } = await loadRoute();
		const response = await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "payload" }));
		expect(response.status).toBe(200);
		if (type === "invoice.paid") expect(queueProPayment).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: "in-1", userId: "user_1", amountPaid: amount }), expect.anything());
		else expect(queueProPayment).not.toHaveBeenCalled();
		const { recordProductOutcome } = jest.requireMock("@/server/product-outcomes");
		if (type === "invoice.paid" && Number(amount) > 0) expect(recordProductOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "payment_verified", creatorId: "user_1", key: "in-1", occurredAt: new Date(1900000000 * 1000), metadata: { amountMinor: amount, currency: "eur", billingReason: "subscription_cycle" } }), expect.anything());
		else if (type === "invoice.payment_failed") expect(recordProductOutcome).toHaveBeenCalledWith(expect.objectContaining({ outcome: "payment_failed", key: "evt_paid", creatorId: "user_1" }));
		else expect(recordProductOutcome).not.toHaveBeenCalled();
	});
});

describe("refund reporting", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		findEvent.mockResolvedValue(undefined);
		insertReturning.mockResolvedValue([{ id: "claimed" }]);
		refundOwners.mockResolvedValue([{ id: "user_1" }]);
	});
	it.each(["refund.created", "refund.updated"])("records only succeeded %s by refund identity", async (type) => {
		const refund = { id: "re_1", status: "succeeded", amount: 50, currency: "eur", charge: "ch_1" };
		const retrieve = jest.fn().mockResolvedValue({ customer: "cus_1" });
		getStripe.mockResolvedValue({ webhooks: { constructEvent: () => ({ id: "evt_refund", created: 1900000000, type, data: { object: refund } }) }, charges: { retrieve } });
		const { POST } = await loadRoute();
		expect((await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "signed" }))).status).toBe(200);
		expect(retrieve).toHaveBeenCalledWith("ch_1");
		expect(jest.requireMock("@/server/product-outcomes").recordProductOutcome).toHaveBeenCalledWith({ outcome: "refund_succeeded", creatorId: "user_1", key: "re_1", occurredAt: new Date(1900000000 * 1000), metadata: { amountMinor: 50, currency: "eur" } });
		expect(syncStripeSubscription).not.toHaveBeenCalled();
	});
	it.each(["pending", "failed", "canceled"])("does not report %s refunds as money returned", async (status) => {
		const retrieve = jest.fn();
		getStripe.mockResolvedValue({ webhooks: { constructEvent: () => ({ id: "evt_refund", type: "refund.updated", data: { object: { id: "re_1", status, amount: 50, charge: "ch_1" } } }) }, charges: { retrieve } });
		const { POST } = await loadRoute();
		expect((await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "signed" }))).status).toBe(200);
		expect(retrieve).not.toHaveBeenCalled();
		expect(jest.requireMock("@/server/product-outcomes").recordProductOutcome).not.toHaveBeenCalled();
	});
	it.each([{ owners: [] }, { owners: [{ id: "one" }, { id: "two" }] }])("does not attribute refunds without exactly one matching creator", async ({ owners }) => {
		refundOwners.mockResolvedValue(owners);
		getStripe.mockResolvedValue({ webhooks: { constructEvent: () => ({ id: "evt_refund", type: "refund.updated", created: 1900000000, data: { object: { id: "re_1", status: "succeeded", amount: 50, currency: "eur", charge: { id: "ch_1" } } } }) }, charges: { retrieve: async () => ({ customer: { id: "cus_1" } }) } });
		const { POST } = await loadRoute();
		expect((await POST(new Request("http://localhost/payment/webhook", { method: "POST", body: "signed" }))).status).toBe(200);
		expect(jest.requireMock("@/server/product-outcomes").recordProductOutcome).not.toHaveBeenCalled();
	});
});
