/** @jest-environment node */
import { createHmac } from "node:crypto";

const claim = jest.fn();
const finish = jest.fn();
const fail = jest.fn();
const processCreemEvent = jest.fn();
jest.mock("@/server/billing-webhook-claim", () => ({ WEBHOOK_SIGNATURE_TOLERANCE_SECONDS: 3 * 24 * 60 * 60, claimBillingWebhookEvent: (...args: unknown[]) => claim(...args), finishBillingWebhookEvent: (...args: unknown[]) => finish(...args), failBillingWebhookEvent: (...args: unknown[]) => fail(...args) }));
jest.mock("@/server/creem/webhook", () => ({ HANDLED_CREEM_EVENTS: new Set(["subscription.trialing", "checkout.completed"]), processCreemEvent: (...args: unknown[]) => processCreemEvent(...args) }));
jest.mock("@/server/conversion-health", () => ({ recordConversionOperation: jest.fn() }));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: jest.fn() }));

const SECRET = "whsec_Y3JlZW1fdGVzdF9zZWNyZXQ=";

function subscriptionEvent(id = "evt_1", eventType = "subscription.trialing") {
	return JSON.stringify({
		id,
		eventType,
		created_at: 1767225600000,
		object: {
			id: "sub_c1",
			mode: "test",
			object: "subscription",
			product: { id: "prod_1", mode: "test", object: "product", name: "Pro", description: "Pro", price: 299, currency: "EUR", billing_type: "recurring", billing_period: "every-month", status: "active", tax_mode: "inclusive", tax_category: "saas", external_id: "clipify_pro_monthly", metadata: null, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
			customer: { id: "cust_1", mode: "test", object: "customer", email: "a@example.com", country: "DE", created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z" },
			collection_method: "charge_automatically",
			status: "trialing",
			current_period_start_date: "2027-01-01T00:00:00Z",
			current_period_end_date: "2027-02-10T00:00:00Z",
			created_at: "2027-01-01T00:00:00Z",
			updated_at: "2027-01-01T00:00:00Z",
			metadata: { userId: "user-1", migrationId: "6f1c3c8e-0000-4000-8000-000000000001" },
		},
	});
}

function signed(body: string, secret = SECRET) {
	return new Request("http://localhost/payment/creem/webhook", { method: "POST", body, headers: { "creem-signature": createHmac("sha256", secret).update(body).digest("hex") } });
}

/** Signs in the Standard Webhooks format, which carries a timestamp that is checked against the tolerance. */
function signedStandard(body: string, ageSeconds: number) {
	const id = "msg_1";
	const timestamp = Math.floor(Date.now() / 1000) - ageSeconds;
	const signature = createHmac("sha256", Buffer.from(SECRET.slice("whsec_".length), "base64"))
		.update(`${id}.${timestamp}.${body}`)
		.digest("base64");
	return new Request("http://localhost/payment/creem/webhook", { method: "POST", body, headers: { "webhook-id": id, "webhook-timestamp": String(timestamp), "webhook-signature": `v1,${signature}` } });
}

async function loadRoute() {
	jest.resetModules();
	process.env.CREEM_WEBHOOK_SECRET = SECRET;
	return import("@/app/payment/creem/webhook/route");
}

describe("Creem webhook route", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		claim.mockResolvedValue({ status: "claimed", processingStartedAt: new Date("2027-01-01T00:00:00Z") });
		processCreemEvent.mockResolvedValue(undefined);
	});

	it("rejects a bad signature without touching the database", async () => {
		const { POST } = await loadRoute();
		const response = await POST(signed(subscriptionEvent(), "wrong"));
		expect(response.status).toBe(400);
		expect(claim).not.toHaveBeenCalled();
	});

	it("refuses to run without a configured secret", async () => {
		const { POST } = await loadRoute();
		delete process.env.CREEM_WEBHOOK_SECRET;
		expect((await POST(signed(subscriptionEvent()))).status).toBe(503);
	});

	it("claims, processes and finishes a verified event under the creem provider", async () => {
		const { POST } = await loadRoute();
		const response = await POST(signed(subscriptionEvent()));
		expect(response.status).toBe(200);
		expect(claim).toHaveBeenCalledWith("creem", { id: "evt_1", type: "subscription.trialing" });
		expect(processCreemEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "evt_1", eventType: "subscription.trialing" }));
		expect(finish).toHaveBeenCalledWith("creem", "evt_1", expect.any(Date));
	});

	it("acknowledges a retry of an event that was already processed", async () => {
		claim.mockResolvedValue({ status: "processed" });
		const { POST } = await loadRoute();
		const response = await POST(signed(subscriptionEvent()));
		expect(await response.json()).toEqual({ duplicate: true });
		expect(processCreemEvent).not.toHaveBeenCalled();
	});

	it("asks Creem to retry while another worker holds the event", async () => {
		claim.mockResolvedValue({ status: "busy" });
		const { POST } = await loadRoute();
		expect((await POST(signed(subscriptionEvent()))).status).toBe(503);
	});

	it("marks the event failed and returns 500 so Creem retries", async () => {
		processCreemEvent.mockRejectedValue(new Error("Stripe timeout"));
		const { POST } = await loadRoute();
		const response = await POST(signed(subscriptionEvent()));
		expect(response.status).toBe(500);
		expect(fail).toHaveBeenCalledWith("creem", "evt_1", expect.any(Date), "Stripe timeout");
	});

	it("ignores event types it does not handle", async () => {
		const { POST } = await loadRoute();
		const body = JSON.stringify({ id: "evt_2", eventType: "something.new", created_at: 1, object: {} });
		const response = await POST(signed(body));
		expect(response.status).toBe(200);
		expect(claim).not.toHaveBeenCalled();
	});

	it("accepts a signed event that Payload Bay delivers hours later", async () => {
		const { POST } = await loadRoute();
		const response = await POST(signedStandard(subscriptionEvent(), 6 * 60 * 60));
		expect(response.status).toBe(200);
		expect(processCreemEvent).toHaveBeenCalled();
	});

	it("still rejects a signed event older than three days", async () => {
		const { POST } = await loadRoute();
		const response = await POST(signedStandard(subscriptionEvent(), 4 * 24 * 60 * 60));
		expect(response.status).toBe(400);
		expect(claim).not.toHaveBeenCalled();
	});
});
