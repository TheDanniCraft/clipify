/** @jest-environment node */
import type { createMcpPostgresFixture as CreateFixture } from "../../support/mcp/postgres";

let mockDb: Awaited<ReturnType<typeof CreateFixture>>["db"];
jest.mock("@/db/client", () => ({
	get db() {
		return mockDb;
	},
}));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: jest.fn(), captureMessage: jest.fn() }));

import { createMcpPostgresFixture } from "../../support/mcp/postgres";
import { startMigration, findMigrationForCreem, applyMigrationOnCreemStart } from "@/server/billing-migration/service";
import { syncCreemSubscription, snapshotCreemSubscription, CreemSubscriptionIdCollisionError } from "@/server/creem/sync";
import { claimBillingWebhookEvent } from "@/server/billing-webhook-claim";

jest.setTimeout(90_000);
const DAY = 86_400_000;
const env = { ...process.env };

describe("billing migration against PostgreSQL", () => {
	let fixture: Awaited<ReturnType<typeof createMcpPostgresFixture>>;
	beforeAll(async () => {
		Object.assign(process.env, { APP_ENV: "test", E2E_TEST_MODE: "true", NEXT_PUBLIC_BASE_URL: "https://clipify.test" });
		fixture = await createMcpPostgresFixture();
		mockDb = fixture.db;
	});
	afterAll(async () => {
		process.env = env;
		await fixture?.close();
	});

	async function seedStripeSubscriber(userId: string, periodEnd: Date, cancelAtPeriodEnd = false) {
		await fixture.pool.query("INSERT INTO users(id,email,username,avatar,role,plan) VALUES($1,$2,$1,'','user','pro')", [userId, `${userId}@example.invalid`]);
		await fixture.pool.query("INSERT INTO billing_subscriptions(id,user_id,provider,stripe_customer_id,status,current_period_end,cancel_at_period_end) VALUES($1,$2,'stripe',$3,'active',$4,$5)", [`sub_${userId}`, userId, `cus_${userId}`, periodEnd, cancelAtPeriodEnd]);
		await fixture.pool.query("INSERT INTO billing_subscription_items(id,subscription_id,product_key,stripe_product_id,stripe_price_id,currency,billing_interval) VALUES($1,$2,'pro','prod_pro','price_monthly','eur','month')", [`si_${userId}`, `sub_${userId}`]);
	}

	it("creates one legacy-price checkout per user, carries over paid days plus bonus, and schedules the Stripe cancel when the Creem trial starts", async () => {
		const now = new Date();
		await fixture.pool.query("INSERT INTO billing_migration_settings(id,phase,opens_at,cutoff_at) VALUES(1,'open',$1,$2) ON CONFLICT (id) DO UPDATE SET phase='open',opens_at=$1,cutoff_at=$2", [new Date(now.getTime() - DAY), new Date(now.getTime() + 60 * DAY)]);
		const periodEnd = new Date(now.getTime() + 20 * DAY);
		await seedStripeSubscriber("mover", periodEnd);

		const first = await startMigration({ id: "mover", email: "mover@example.invalid" }, "https://clipify.test/dashboard/settings/migration?checkout=success", now);
		const second = await startMigration({ id: "mover", email: "mover@example.invalid" }, "https://clipify.test/dashboard/settings/migration?checkout=success", now);
		expect(first.ok).toBe(true);
		expect(second).toEqual(first);
		const rows = (await fixture.pool.query("SELECT id,state,tier,trial_days,bonus_days,legacy_price,stripe_action FROM billing_migrations WHERE user_id='mover'")).rows;
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ state: "checkout_created", tier: "legacy_bonus", trial_days: 50, bonus_days: 30, legacy_price: true, stripe_action: "cancel_at_period_end" });

		const migration = await findMigrationForCreem({ migrationId: rows[0].id });
		const snapshot = snapshotCreemSubscription({ id: "creem_sub_mover", status: "trialing", customer: { id: "creem_cust_mover" }, product: { id: "prod_legacy", externalId: "clipify_pro_monthly", billingPeriod: "every-month", price: 299, currency: "EUR" }, currentPeriodEndDate: new Date(now.getTime() + 50 * DAY), metadata: { userId: "mover", migrationId: rows[0].id } } as never);
		await syncCreemSubscription(snapshot, now.getTime(), "mover");
		await applyMigrationOnCreemStart(migration!, { creemSubscriptionId: "creem_sub_mover", creemCustomerId: "creem_cust_mover" });

		const stripe = (await fixture.pool.query("SELECT cancel_at_period_end FROM billing_subscriptions WHERE id='sub_mover'")).rows[0];
		const creem = (await fixture.pool.query("SELECT provider,status,creem_customer_id FROM billing_subscriptions WHERE id='creem_sub_mover'")).rows[0];
		const state = (await fixture.pool.query("SELECT state FROM billing_migrations WHERE id=$1", [rows[0].id])).rows[0];
		expect(stripe.cancel_at_period_end).toBe(true);
		expect(creem).toMatchObject({ provider: "creem", status: "trialing", creem_customer_id: "creem_cust_mover" });
		expect(state.state).toBe("stripe_cancel_scheduled");
		expect(await startMigration({ id: "mover", email: "mover@example.invalid" }, "https://clipify.test/x", now)).toMatchObject({ ok: false, code: "ALREADY_MIGRATED" });
	});

	it("switches an open monthly checkout to yearly when the subscriber picks yearly", async () => {
		const now = new Date();
		await seedStripeSubscriber("switcher", new Date(now.getTime() + 20 * DAY));
		const monthly = await startMigration({ id: "switcher", email: "switcher@example.invalid" }, "https://clipify.test/x", now);
		const yearly = await startMigration({ id: "switcher", email: "switcher@example.invalid" }, "https://clipify.test/x", now, { cycle: "yearly" });
		const again = await startMigration({ id: "switcher", email: "switcher@example.invalid" }, "https://clipify.test/x", now, { cycle: "yearly" });
		expect(monthly.ok && yearly.ok).toBe(true);
		expect(yearly).not.toEqual(monthly);
		expect(again).toEqual(yearly);
		const rows = (await fixture.pool.query("SELECT state,plan_cycle,creem_product_id,legacy_price,trial_days FROM billing_migrations WHERE user_id='switcher' ORDER BY created_at, state")).rows;
		expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ state: "abandoned", plan_cycle: "monthly" }), expect.objectContaining({ state: "checkout_created", plan_cycle: "yearly", creem_product_id: "e2e-creem-standard-yearly", legacy_price: true, trial_days: 50 })]));
		expect(rows).toHaveLength(2);
	});

	it("offers a cancelling subscriber the new price with no bonus", async () => {
		const now = new Date();
		await seedStripeSubscriber("leaver", new Date(now.getTime() + 10 * DAY), true);
		expect((await startMigration({ id: "leaver", email: "leaver@example.invalid" }, "https://clipify.test/x", now)).ok).toBe(true);
		expect((await fixture.pool.query("SELECT tier,trial_days,bonus_days,legacy_price,stripe_action FROM billing_migrations WHERE user_id='leaver'")).rows[0]).toMatchObject({ tier: "new_price", trial_days: 10, bonus_days: 0, legacy_price: false, stripe_action: "none" });
	});

	it("refuses a Creem subscription whose ID already belongs to a Stripe row", async () => {
		const snapshot = snapshotCreemSubscription({ id: "sub_mover", status: "active", customer: { id: "creem_cust_x" }, product: { id: "prod_x", externalId: "clipify_pro_monthly", billingPeriod: "every-month" }, metadata: { userId: "mover" } } as never);
		await expect(syncCreemSubscription(snapshot, Date.now(), "mover")).rejects.toBeInstanceOf(CreemSubscriptionIdCollisionError);
	});

	it("keeps Stripe and Creem webhook IDs apart", async () => {
		for (const provider of ["stripe", "creem"] as const) expect(await claimBillingWebhookEvent(provider, { id: "evt_same", type: "x" })).toMatchObject({ status: "claimed" });
		for (const provider of ["stripe", "creem"] as const) expect(await claimBillingWebhookEvent(provider, { id: "evt_same", type: "x" })).toEqual({ status: "busy" });
		expect((await fixture.pool.query("SELECT id,provider FROM billing_webhook_events WHERE id LIKE '%evt_same' ORDER BY id")).rows).toEqual([
			{ id: "creem:evt_same", provider: "creem" },
			{ id: "evt_same", provider: "stripe" },
		]);
	});
});
