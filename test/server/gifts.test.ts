/** @jest-environment ./test/helpers/pgliteEnvironment.cjs */
import type { PGlite as PGliteDatabase } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

let client: ReturnType<typeof drizzle>;
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({
	get db() {
		return client;
	},
}));
const agency = jest.fn();
jest.mock("@lib/entitlements", () => ({ hasActiveAgencyAllocation: (...args: unknown[]) => agency(...args) }));
const queueGrantEmails = jest.fn();
jest.mock("@/server/notifications/benefit-events", () => ({ queueGrantEmails: (...args: unknown[]) => queueGrantEmails(...args) }));

import { getGiftHealth } from "@/server/gifts-health";
import { addMonths, closeFreeGift, checkCardGift, closeAdminGift, createAdminGift, createUnpaidGift, findGift, findOpening, listFreeGifts, listSentGifts, markGiftPaid, openGift, recordCardGift, redeemFreeGift, replaceGiftLink, savesGifts, startDueSavedGifts, startSavedGifts, takeBackRefundedGift } from "@/server/gifts";

declare const PGlite: typeof import("@electric-sql/pglite").PGlite;
let database: PGliteDatabase;
const NOW = new Date("2026-12-25T10:00:00Z");
/** One entitlement row that gives everyone who pays one Christmas present to give away. */
const EVERY_PAYER = "00000000-0000-4000-8000-000000000001";
const freeGift = async (user: string | null, gift: object | null, id: string | null = null, endsAt: string | null = "2027-01-06T23:00:00Z") => (await database.query<{ id: string }>("INSERT INTO entitlement_grants (id, user_id, entitlement, source, gift, starts_at, ends_at) VALUES (coalesce($1::uuid, gen_random_uuid()), $2, 'free_gift', 'promo', $3, '2026-12-24', $4) RETURNING id", [id, user, gift && JSON.stringify(gift), endsAt])).rows[0]!.id;
const open = (code: string, id = "friend", now = NOW) => openGift(code, id, now);
const newCode = async (sender = "payer") => {
	return (await redeemFreeGift(sender, EVERY_PAYER, { theme: "classic", message: "" }, NOW))!.code;
};
const adminGift = (input: Partial<Parameters<typeof createAdminGift>[0]> = {}) => createAdminGift({ adminId: "payer", senderName: "Daniel", message: "", theme: "classic", months: 1, maxUses: 3, expiresAt: null, requiresCard: false, ...input });
const boughtGift = async (months = 3) => {
	const gift = await createUnpaidGift("free", months, { theme: "classic", message: "" });
	await markGiftPaid({ giftId: gift.id, checkoutId: "ch_1", orderId: "ord_1" }, NOW);
	return gift;
};
const setPlan = (id: string, plan: string) => database.query("UPDATE users SET plan = $2 WHERE id = $1", [id, plan]);
const grants = async () => (await database.query<{ user_id: string; reason: string; starts_at: Date; ends_at: Date }>("SELECT * FROM entitlement_grants WHERE source = 'promo' AND entitlement = 'pro_access' AND user_id IS NOT NULL")).rows;
const grant = (user: string | null, endsAt: string | null, source = "support") => database.query("INSERT INTO entitlement_grants (user_id, source, starts_at, ends_at) VALUES ($1, $2, '2026-12-01', $3)", [user, source, endsAt]);

describe("gift links (embedded PostgreSQL)", () => {
	beforeAll(async () => {
		database = new PGlite();
		client = drizzle(database);
		// Minimal isolated database fixture, never a production migration.
		await database.exec(`
			CREATE TABLE users (id varchar PRIMARY KEY, username varchar NOT NULL, plan varchar NOT NULL);
			CREATE TABLE gift_links (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar NOT NULL UNIQUE, kind varchar NOT NULL, sender_id varchar, sender_name varchar, message varchar, months integer NOT NULL, max_uses integer NOT NULL DEFAULT 1, uses integer NOT NULL DEFAULT 0, requires_card boolean NOT NULL DEFAULT false, theme varchar NOT NULL DEFAULT 'classic', grant_id uuid, paid_at timestamptz, creem_checkout_id varchar UNIQUE, creem_order_id varchar, expires_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (grant_id, sender_id));
		CREATE TABLE gift_openings (gift_id uuid NOT NULL, user_id varchar NOT NULL, grant_id uuid, opened_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, PRIMARY KEY (gift_id, user_id));
			CREATE TABLE entitlement_grants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id varchar REFERENCES users(id), entitlement varchar NOT NULL DEFAULT 'pro_access', source varchar NOT NULL, reason varchar, external_reference varchar, gift jsonb, starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (source, external_reference, entitlement));
		`);
	}, 30000);
	beforeEach(async () => {
		agency.mockReset().mockResolvedValue(false);
		queueGrantEmails.mockReset().mockResolvedValue(undefined);
		await database.exec("TRUNCATE users, gift_links, gift_openings, entitlement_grants CASCADE; INSERT INTO users VALUES ('payer', 'Payer', 'pro'), ('payer2', 'Second', 'pro'), ('free', 'free', 'free'), ('friend', 'friend', 'free')");
		await freeGift(null, { plan: "pro" }, EVERY_PAYER);
	});
	afterAll(async () => {
		await database?.close();
	});

	it("replaces the link of a gift only while it is unopened and paid, and only for its sender", async () => {
		const old = await newCode();
		expect(await replaceGiftLink("payer2", old, NOW)).toBeNull();
		const renewed = (await replaceGiftLink("payer", old, NOW))!;
		expect(renewed).toMatchObject({ kind: "free", senderId: "payer", uses: 0 });
		expect(renewed.code).not.toBe(old);
		expect(await open(old)).toEqual({ ok: false, code: "NOT_FOUND" });
		expect(await listSentGifts("payer")).toHaveLength(1);
		expect(await listFreeGifts("payer", NOW)).toEqual([]);
		expect(await open(renewed.code)).toMatchObject({ ok: true });
		expect(await replaceGiftLink("payer", renewed.code, NOW)).toBeNull();
		expect(await replaceGiftLink("payer", (await adminGift())!.code, NOW)).toBeNull();
		expect(await replaceGiftLink("free", (await createUnpaidGift("free", 1, { theme: "classic", message: "" }))!.code, NOW)).toBeNull();
	});

	it("covers everyone who pays with one entitlement, once each, also when two tabs click at once", async () => {
		expect(await listFreeGifts("payer", NOW)).toEqual([{ id: EVERY_PAYER, months: 1 }]);
		expect(await listFreeGifts("free", NOW)).toEqual([]);
		expect(await redeemFreeGift("free", EVERY_PAYER, { theme: "classic", message: "" }, NOW)).toBeNull();

		const [first, second] = await Promise.all([redeemFreeGift("payer", EVERY_PAYER, { theme: "classic", message: "" }, NOW), redeemFreeGift("payer", EVERY_PAYER, { theme: "classic", message: "" }, NOW)]);
		expect(first).toMatchObject({ kind: "free", theme: "classic", months: 1, uses: 0 });
		expect(second!.code).toBe(first!.code);
		expect(first!.code).toMatch(/^[A-HJ-KM-NP-Z2-9]{4}(-[A-HJ-KM-NP-Z2-9]{4}){2}$/);
		expect(await listFreeGifts("payer", NOW)).toEqual([]);
		expect(await listFreeGifts("payer2", NOW)).toHaveLength(1);
		expect(await listFreeGifts("payer2", new Date("2027-02-01T10:00:00Z"))).toEqual([]);
		expect(await redeemFreeGift("payer2", EVERY_PAYER, { theme: "classic", message: "" }, new Date("2027-02-01T10:00:00Z"))).toBeNull();
		expect(queueGrantEmails).not.toHaveBeenCalled();
	});

	it("lets the sender choose the theme, and reads the months", async () => {
		const plain = await freeGift("free", null);
		const quarter = await freeGift("free", { months: 3 }, null, null);
		expect(await listFreeGifts("free", NOW)).toEqual(
			expect.arrayContaining([
				{ id: plain, months: 1 },
				{ id: quarter, months: 3 },
			]),
		);
		expect(await redeemFreeGift("payer", plain, { theme: "classic", message: "" }, NOW)).toBeNull();
		expect(await redeemFreeGift("free", quarter, { theme: "christmas", message: "" }, NOW)).toMatchObject({ months: 3, theme: "christmas" });
		expect(await listFreeGifts("free", NOW)).toHaveLength(1);
	});

	it("is no Pro for the sender, and closes its unopened links when it is removed", async () => {
		const [code, opened] = [await newCode(), await newCode("payer2")];
		await open(opened);
		await setPlan("payer", "free");
		expect(await open((await adminGift({ adminId: "payer2" })).code, "payer")).toMatchObject({ ok: true, period: { startsAt: NOW.toISOString() } });

		await database.query("UPDATE entitlement_grants SET revoked_at = now() WHERE entitlement = 'free_gift'");
		await closeFreeGift(EVERY_PAYER, NOW, client as never);
		expect(await listSentGifts("payer")).toEqual([]);
		expect(await listSentGifts("payer2")).toHaveLength(1);
		expect(await open(code)).toEqual({ ok: false, code: "ENDED" });
	});

	it("gives the friend one month and names the sender in their email", async () => {
		const code = await newCode();
		const period = { startsAt: "2026-12-25T10:00:00.000Z", endsAt: "2027-01-25T10:00:00.000Z" };
		expect(await open(` ${code.toLowerCase()} `)).toEqual({ ok: true, period });
		expect(queueGrantEmails).toHaveBeenCalledWith(expect.objectContaining({ userId: "friend", reason: "A present from Payer" }), expect.anything());
		const gift = (await findGift(code))!;
		expect(gift).toMatchObject({ sender: "Payer", uses: 1 });
		expect(await findOpening(gift.id, "friend")).toEqual({ isSaved: false, period });
		expect(await listSentGifts("payer")).toEqual([{ code, months: 1, kind: "free", uses: 1, message: null, theme: "classic" }]);
	});

	it("starts after the free Pro everyone has, so no day is lost", async () => {
		await grant(null, "2027-01-06T23:00:00Z", "promo");
		await grant("friend", "2026-12-28T00:00:00Z", "reverse_trial");
		expect(await open(await newCode())).toEqual({ ok: true, period: { startsAt: "2027-01-06T23:00:00.000Z", endsAt: "2027-02-06T23:00:00.000Z" } });
	});

	it("opens once, even when two people click at the same moment", async () => {
		const code = await newCode();
		const results = await Promise.all([open(code, "friend"), open(code, "free")]);
		expect(results.filter((result) => result.ok)).toHaveLength(1);
		expect(results).toContainEqual({ ok: false, code: "ALREADY_OPENED" });
		expect(await grants()).toHaveLength(1);
	});

	it("allows one present of the same offer per person, but any number of bought gifts after each other", async () => {
		await open(await newCode());
		expect(await open(await newCode("payer2"))).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		expect(await open((await boughtGift()).code)).toEqual({ ok: true, period: { startsAt: "2027-01-25T10:00:00.000Z", endsAt: "2027-04-25T10:00:00.000Z" } });
	});

	it("stays wrapped for the sender and unknown codes", async () => {
		const code = await newCode();
		expect(await open(code, "payer")).toEqual({ ok: false, code: "OWN_GIFT" });
		expect(await open("AAAA-AAAA-AAAA")).toEqual({ ok: false, code: "NOT_FOUND" });
		expect((await findGift(code))?.uses).toBe(0);
	});

	it("saves gifts for someone whose free Pro has no end, and starts them if it ends after all", async () => {
		await grant("friend", null, "partner");
		const gift = await adminGift({ maxUses: 0 });
		expect(await open(gift.code)).toEqual({ ok: true, period: null });
		expect(await open(gift.code)).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		expect(await findOpening(gift.id, "friend")).toEqual({ isSaved: true, period: null });
		await startDueSavedGifts(NOW);
		expect(await grants()).toHaveLength(0);

		await database.query("UPDATE entitlement_grants SET ends_at = $1 WHERE user_id = 'friend'", [NOW.toISOString()]);
		await startDueSavedGifts(NOW);
		await startDueSavedGifts(NOW);
		expect(await grants()).toHaveLength(1);
		// Partners keep Pro for another week, and the gift starts after it.
		expect(await findOpening(gift.id, "friend")).toEqual({ isSaved: false, period: { startsAt: "2027-01-01T10:00:00.000Z", endsAt: "2027-02-01T10:00:00.000Z" } });
	});

	it("stays wrapped when saving fails", async () => {
		const code = await newCode();
		queueGrantEmails.mockRejectedValueOnce(new Error("outbox"));
		await expect(open(code)).rejects.toThrow("outbox");
		expect(await grants()).toHaveLength(0);
		expect(await open(code)).toMatchObject({ ok: true });
	});

	it("saves gifts for someone who pays and starts them one after another when their plan ends", async () => {
		const present = (await findGift(await newCode()))!;
		const admin = await adminGift({ months: 2 });
		expect(await open(present.code, "payer2")).toEqual({ ok: true, period: null });
		expect(await open(admin.code, "payer2", new Date("2026-12-26T10:00:00Z"))).toEqual({ ok: true, period: null });
		expect(await findOpening(present.id, "payer2")).toEqual({ isSaved: true, period: null });
		await startSavedGifts("payer2", NOW);
		expect(await grants()).toHaveLength(0);

		await setPlan("payer2", "free");
		const ended = new Date("2027-03-01T00:00:00Z");
		await Promise.all([startSavedGifts("payer2", ended), startSavedGifts("payer2", ended)]);
		expect(await grants()).toHaveLength(2);
		expect(await findOpening(present.id, "payer2")).toEqual({ isSaved: false, period: { startsAt: "2027-03-01T00:00:00.000Z", endsAt: "2027-04-01T00:00:00.000Z" } });
		expect(await findOpening(admin.id, "payer2")).toEqual({ isSaved: false, period: { startsAt: "2027-04-01T00:00:00.000Z", endsAt: "2027-06-01T00:00:00.000Z" } });
	});

	it("lines up another gift after a saved one was used, and saves it again when they pay again", async () => {
		await open((await adminGift()).code, "payer2");
		await setPlan("payer2", "free");
		await startSavedGifts("payer2", NOW);

		const duringFirst = await open((await adminGift()).code, "payer2", new Date("2027-01-10T10:00:00Z"));
		expect(duringFirst).toEqual({ ok: true, period: { startsAt: "2027-01-25T10:00:00.000Z", endsAt: "2027-02-25T10:00:00.000Z" } });
		const afterBoth = await open((await adminGift()).code, "payer2", new Date("2027-05-01T10:00:00Z"));
		expect(afterBoth).toMatchObject({ ok: true, period: { startsAt: "2027-05-01T10:00:00.000Z" } });

		await setPlan("payer2", "pro");
		const again = await adminGift({ months: 2 });
		expect(await open(again.code, "payer2", new Date("2027-07-01T10:00:00Z"))).toEqual({ ok: true, period: null });
		await setPlan("payer2", "free");
		await startSavedGifts("payer2", new Date("2027-08-01T10:00:00Z"));
		await startSavedGifts("payer2", new Date("2027-08-02T10:00:00Z"));
		expect(await grants()).toHaveLength(4);
		expect(await findOpening(again.id, "payer2")).toMatchObject({ isSaved: false, period: { startsAt: "2027-08-01T10:00:00.000Z", endsAt: "2027-10-01T10:00:00.000Z" } });
	});

	it("allows a present from another offer, such as the next year", async () => {
		await open(await newCode());
		expect(await open(await newCode("payer2"))).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		const nextYear = await freeGift(null, {});
		expect(await open((await redeemFreeGift("payer2", nextYear, { theme: "classic", message: "" }, NOW))!.code)).toMatchObject({ ok: true });
	});

	it("starts a saved gift later when the billing event was missed, but never while they pay", async () => {
		await open((await adminGift()).code, "payer2");
		await startDueSavedGifts(NOW);
		expect(await grants()).toHaveLength(0);
		await setPlan("payer2", "free");
		await startDueSavedGifts(NOW);
		await startDueSavedGifts(NOW);
		expect(await grants()).toHaveLength(1);
	});

	it("keeps a bought gift closed until it is paid", async () => {
		const gift = await createUnpaidGift("free", 3, { theme: "christmas", message: "" });
		expect(await open(gift.code)).toEqual({ ok: false, code: "NOT_PAID" });
		expect(await listSentGifts("free")).toEqual([]);
		const payment = { giftId: gift.id, checkoutId: "ch_1", orderId: "ord_1" };
		await markGiftPaid(payment, NOW);
		await markGiftPaid(payment, NOW);
		expect(await listSentGifts("free")).toMatchObject([{ kind: "bought", months: 3, theme: "christmas" }]);
		expect(await open(gift.code)).toMatchObject({ ok: true, period: { endsAt: "2027-03-25T10:00:00.000Z" } });
		await expect(markGiftPaid({ ...payment, giftId: null }, NOW)).rejects.toThrow("doesn't exist");
	});

	it("takes a gift back after a full refund, but not after a partial one", async () => {
		const gift = await boughtGift();
		await open(gift.code);
		await takeBackRefundedGift({ checkoutId: null, orderId: "ord_1", isFull: false }, NOW);
		expect(await findOpening(gift.id, "friend")).not.toBeNull();
		await takeBackRefundedGift({ checkoutId: null, orderId: "ord_1", isFull: true }, NOW);
		expect(await findOpening(gift.id, "friend")).toBeNull();
		expect((await database.query("SELECT 1 FROM entitlement_grants WHERE revoked_at IS NULL AND entitlement = 'pro_access'")).rows).toHaveLength(0);
		expect(await open(gift.code, "payer2")).toEqual({ ok: false, code: "ENDED" });
	});

	it("lets several people open an admin link, each of them once, until it ends", async () => {
		const gift = await adminGift({ maxUses: 2, expiresAt: new Date("2027-01-01T00:00:00Z") });
		expect(await open(gift.code)).toMatchObject({ ok: true });
		expect(await open(gift.code)).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		expect(await open(gift.code, "free", new Date("2027-01-01T00:00:00Z"))).toEqual({ ok: false, code: "ENDED" });
		expect(await open(gift.code, "free")).toMatchObject({ ok: true });
		expect(await open(gift.code, "payer2")).toEqual({ ok: false, code: "ALREADY_OPENED" });
		expect(queueGrantEmails).toHaveBeenCalledWith(expect.objectContaining({ reason: "A present from Daniel" }), expect.anything());
		const other = await adminGift();
		expect(await closeAdminGift(other.id)).toBe(true);
		expect(await closeAdminGift(other.id)).toBe(false);
		expect(await open(other.code)).toEqual({ ok: false, code: "ENDED" });
	});

	it("has no limit when the limit is 0", async () => {
		const gift = await adminGift({ maxUses: 0 });
		for (const id of ["friend", "free", "payer2"]) expect(await open(gift.code, id)).toMatchObject({ ok: true });
		expect(await open(gift.code)).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		expect((await getGiftHealth(client as never, NOW)).links).toEqual({ total: 1, active: 1, unopened: 0 });
	});

	it("never opens a card link without its checkout, and counts it once afterwards", async () => {
		const gift = await adminGift({ requiresCard: true });
		expect(await open(gift.code)).toEqual({ ok: false, code: "FAILED" });
		expect(await checkCardGift(gift.code, "payer2", NOW)).toEqual({ ok: false, code: "ALREADY_PRO" });
		expect(await checkCardGift(gift.code, "friend", NOW)).toMatchObject({ ok: true });
		await recordCardGift(gift.id, "friend", NOW);
		await recordCardGift(gift.id, "friend", NOW);
		expect((await findGift(gift.code))?.uses).toBe(1);
		expect(await checkCardGift(gift.code, "friend", NOW)).toEqual({ ok: false, code: "ONE_PER_PERSON" });
		expect(await grants()).toHaveLength(0);
	});

	it("adds free Pro time that is still running to the trial of a card gift", async () => {
		const card = await adminGift({ requiresCard: true });
		expect(await checkCardGift(card.code, "friend", NOW)).toMatchObject({ ok: true, trialDays: 30 });
		expect(await open((await adminGift()).code)).toMatchObject({ ok: true, period: { endsAt: "2027-01-25T10:00:00.000Z" } });
		expect(await checkCardGift(card.code, "friend", NOW)).toMatchObject({ ok: true, trialDays: 61 });
		expect(await checkCardGift(card.code, "friend", new Date("2027-01-15T22:00:00Z"))).toMatchObject({ ok: true, trialDays: 40 });
		await grant("free", "2029-01-01");
		expect(await checkCardGift(card.code, "free", NOW)).toMatchObject({ ok: true, trialDays: 400 });
	});

	it("lets people with Pro open a card gift without a card and saves it", async () => {
		const gift = await adminGift({ requiresCard: true, months: 2 });
		expect(await savesGifts("payer2", NOW)).toBe(true);
		expect(await open(gift.code, "payer2")).toEqual({ ok: true, period: null });
		await setPlan("payer2", "free");
		await startSavedGifts("payer2", NOW);
		expect(await findOpening(gift.id, "payer2")).toMatchObject({ isSaved: false, period: { endsAt: "2027-02-25T10:00:00.000Z" } });

		agency.mockResolvedValue(true);
		expect(await open(gift.code)).toEqual({ ok: true, period: null });
		agency.mockResolvedValue(false);
		await grant("free", null);
		expect(await checkCardGift(gift.code, "free", NOW)).toEqual({ ok: false, code: "ALREADY_PRO" });
		expect(await open(gift.code, "free")).toEqual({ ok: true, period: null });
	});

	it("packs the sender's message with the gift, for good", async () => {
		const packed = await redeemFreeGift("payer", EVERY_PAYER, { theme: "classic", message: "Have fun" }, NOW);
		expect((await findGift(packed!.code))?.message).toBe("Have fun");
		expect(await redeemFreeGift("payer", EVERY_PAYER, { theme: "classic", message: "Changed" }, NOW)).toMatchObject({ code: packed!.code, message: "Have fun" });
		expect(await createUnpaidGift("free", 3, { theme: "classic", message: "Enjoy" })).toMatchObject({ message: "Enjoy" });
		expect(await createUnpaidGift("free", 3, { theme: "classic", message: "" })).toMatchObject({ message: null });
	});

	it("counts gifts for the admin stats and Grafana, without unpaid ones", async () => {
		expect((await getGiftHealth(client as never, NOW)).links).toEqual({ total: 0, active: 0, unopened: 0 });
		await createUnpaidGift("free", 1, { theme: "classic", message: "" });
		await open(await newCode());
		const admin = await adminGift();
		await open(admin.code, "payer2", new Date("2026-12-23T10:00:00Z"));
		await adminGift({ expiresAt: NOW });
		const card = await adminGift({ requiresCard: true });
		await recordCardGift(card.id, "free", NOW);
		await boughtGift();
		expect(await getGiftHealth(client as never, NOW)).toEqual({
			links: { total: 5, active: 3, unopened: 1 },
			opened: { total: 3, last24h: 2, saved: 1, withCard: 1 },
			byKind: { free: { links: 1, opened: 1 }, bought: { links: 1, opened: 0 }, admin: { links: 3, opened: 2 } },
		});
	});

	it("ends on the last day when the month is shorter", () => {
		expect(addMonths(new Date("2026-11-30T12:00:00Z"), 3).toISOString()).toBe("2027-02-28T12:00:00.000Z");
	});
});
