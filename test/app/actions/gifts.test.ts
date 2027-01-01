/** @jest-environment node */
let user: Record<string, unknown> | false;
const mocks = { owns: jest.fn(), limit: jest.fn(), products: jest.fn(), checkout: jest.fn(), capture: jest.fn(), free: jest.fn(), redeem: jest.fn(), list: jest.fn(), unpaid: jest.fn(), open: jest.fn(), check: jest.fn(), replace: jest.fn() };
jest.mock("@actions/auth", () => ({ validateAuth: async () => user }));
jest.mock("@actions/rateLimit", () => ({ tryRateLimit: (...args: unknown[]) => mocks.limit(...args) }));
jest.mock("@actions/utils", () => ({ getBaseUrl: async () => new URL("https://clipify.us") }));
jest.mock("@/auth/creator-ownership", () => ({ ownsCreator: (...args: unknown[]) => mocks.owns(...args) }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemGifts: () => mocks.products(), resolveCreemProduct: async () => ({ productId: "prod_monthly" }) }));
jest.mock("@/server/creem/client", () => ({ createCreemCheckout: (...args: unknown[]) => mocks.checkout(...args) }));
jest.mock("@/server/gifts", () => ({ listFreeGifts: (...args: unknown[]) => mocks.free(...args), redeemFreeGift: (...args: unknown[]) => mocks.redeem(...args), listSentGifts: (...args: unknown[]) => mocks.list(...args), createUnpaidGift: (...args: unknown[]) => mocks.unpaid(...args), openGift: (...args: unknown[]) => mocks.open(...args), checkCardGift: (...args: unknown[]) => mocks.check(...args), replaceGiftLink: (...args: unknown[]) => mocks.replace(...args) }));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => mocks.capture(...args) }));

jest.mock("@/server/campaigns", () => ({ getActiveCampaigns: async () => ({ giftThemes: ["christmas", "christmas-fireplace"] }) }));

import { buyGift, createFreeGift, getOwnGifts, openGiftAction, renewGiftLink, startCardGift } from "@actions/gifts";

const code = "ABCD-EFGH-JKMN";
const grantId = "7d2f6e0a-3f0b-4d56-9d0f-0a7a3d1f2b11";
describe("gift actions", () => {
	beforeEach(() => {
		jest.resetAllMocks();
		user = { id: "me", username: "Me", email: "me@example.com", plan: "free" };
		mocks.owns.mockResolvedValue(true);
		mocks.limit.mockResolvedValue({ success: true });
		mocks.products.mockResolvedValue([{ months: 3, productId: "prod_3", formatted: "€7.49", regular: "€8.97", savings: 16 }]);
		mocks.checkout.mockResolvedValue({ checkoutUrl: "https://creem.io/pay" });
		mocks.list.mockResolvedValue([{ code, months: 1, theme: "christmas", message: null, uses: 0 }]);
		mocks.free.mockResolvedValue([{ id: grantId, months: 1 }]);
		mocks.redeem.mockResolvedValue({ code, months: 1, theme: "classic", message: null, uses: 0 });
		mocks.unpaid.mockResolvedValue({ id: "gift-1", code, months: 3 });
		mocks.open.mockResolvedValue({ ok: true, period: null });
	});

	it("shows someone their gifts, their free ones and what they can buy", async () => {
		const sent = { code, url: `https://clipify.us/gift/${code}`, months: 1, message: "", theme: "christmas", isClaimed: false };
		expect(await getOwnGifts()).toEqual({ free: [{ id: grantId, months: 1 }], gifts: [sent], options: [{ months: 3, formatted: "€7.49", regular: "€8.97", savings: 16 }], themes: ["christmas", "christmas-fireplace", "classic"] });
		mocks.products.mockRejectedValue(new Error("creem"));
		mocks.list.mockResolvedValue([{ code, months: 1, theme: "gone", message: "Hi", uses: 1 }]);
		expect(await getOwnGifts()).toMatchObject({ gifts: [{ theme: "gone", message: "Hi", isClaimed: true }], options: [] });
	});

	it("replaces a link for its creator only", async () => {
		mocks.replace.mockResolvedValueOnce({ code: "NEW", months: 1, theme: "classic", message: null, uses: 0 }).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("database"));
		expect(await renewGiftLink(code)).toMatchObject({ code: "NEW", url: "https://clipify.us/gift/NEW" });
		expect(mocks.replace).toHaveBeenCalledWith("me", code);
		expect(await renewGiftLink(code)).toBeNull();
		expect(await renewGiftLink(code)).toBeNull();
		expect(mocks.capture).toHaveBeenCalledTimes(1);
		expect(await renewGiftLink("x".repeat(41))).toBeNull();
		mocks.limit.mockResolvedValueOnce({ success: false });
		expect(await renewGiftLink(code)).toBeNull();
		mocks.owns.mockResolvedValueOnce(false);
		expect(await renewGiftLink(code)).toBeNull();
		user = false;
		expect(await renewGiftLink(code)).toBeNull();
		expect(mocks.replace).toHaveBeenCalledTimes(3);
	});

	it("turns a free gift into a link", async () => {
		expect(await createFreeGift(grantId, "christmas", " Have fun ")).toMatchObject({ url: `https://clipify.us/gift/${code}`, isClaimed: false });
		expect(mocks.redeem).toHaveBeenCalledWith("me", grantId, { theme: "christmas", message: "Have fun" });
		expect(await createFreeGift("nope", "christmas", "")).toBeNull();
		expect(await createFreeGift(grantId, "gone", "")).toBeNull();
		expect(mocks.redeem).toHaveBeenCalledTimes(1);
		mocks.redeem.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("database"));
		expect(await createFreeGift(grantId, "classic", "")).toBeNull();
		expect(await createFreeGift(grantId, "classic", "")).toBeNull();
		expect(mocks.capture).toHaveBeenCalledTimes(1);
	});

	it.each([
		["visitors", () => (user = false)],
		["admins viewing the account", () => (user = { ...(user as object), adminView: { active: true } })],
		["team members", () => mocks.owns.mockResolvedValue(false)],
	])("gives %s nothing to see, buy or open", async (_, change) => {
		change();
		expect(await getOwnGifts()).toEqual({ free: [], gifts: [], options: [], themes: [] });
		expect(await buyGift(3, "classic", "Hi")).toEqual({ ok: false });
		expect(await createFreeGift(grantId, "classic", "")).toBeNull();
		expect(mocks.redeem).not.toHaveBeenCalled();
		expect(await openGiftAction(code)).toMatchObject({ ok: false });
		expect(await startCardGift(code)).toMatchObject({ ok: false });
		expect(mocks.checkout).not.toHaveBeenCalled();
		expect(mocks.open).not.toHaveBeenCalled();
	});

	it("opens a one-time checkout that names the gift", async () => {
		expect(await buyGift(3, "classic", "Hi")).toEqual({ ok: true, url: "https://creem.io/pay" });
		expect(mocks.checkout).toHaveBeenCalledWith(expect.objectContaining({ productId: "prod_3", successUrl: `https://clipify.us/gift/${code}?paid=1`, metadata: { product: "pro_gift", giftId: "gift-1", userId: "me" } }));
		expect(await buyGift(5, "classic", "")).toEqual({ ok: false });
		mocks.checkout.mockResolvedValue({});
		expect(await buyGift(3, "classic", "Hi")).toEqual({ ok: false });
		expect(mocks.capture).toHaveBeenCalledTimes(1);
	});

	it("packs the message, and refuses one that is too long", async () => {
		await createFreeGift(grantId, "classic", " Have fun ");
		expect(mocks.redeem).toHaveBeenCalledWith("me", grantId, { theme: "classic", message: "Have fun" });
		mocks.redeem.mockClear();
		expect(await createFreeGift(grantId, "classic", "x".repeat(201))).toBeNull();
		expect(await buyGift(3, "classic", "x".repeat(201))).toEqual({ ok: false });
		expect(mocks.redeem).not.toHaveBeenCalled();
		expect(mocks.checkout).not.toHaveBeenCalled();
	});

	it("opens a gift, and explains a failure", async () => {
		expect(await openGiftAction(code)).toEqual({ ok: true, period: null });
		expect(await openGiftAction(7 as never)).toEqual({ ok: false, code: "NOT_FOUND" });
		mocks.open.mockRejectedValue(new Error("database"));
		expect(await openGiftAction(code)).toEqual({ ok: false, code: "FAILED" });
		mocks.limit.mockResolvedValue({ success: false });
		expect(await openGiftAction(code)).toEqual({ ok: false, code: "FAILED" });
		expect(await startCardGift(code)).toEqual({ ok: false, code: "FAILED" });
	});

	it("starts a free trial for a gift that needs a card", async () => {
		mocks.check.mockResolvedValue({ ok: true, gift: { id: "gift-1", months: 2, requiresCard: true }, trialDays: 75 });
		expect(await startCardGift(code)).toEqual({ ok: true, url: "https://creem.io/pay" });
		expect(mocks.checkout).toHaveBeenCalledWith(expect.objectContaining({ productId: "prod_monthly", trialPeriodDays: 75, metadata: expect.objectContaining({ cardGiftId: "gift-1", userId: "me" }) }));
		mocks.check.mockResolvedValue({ ok: true, gift: { id: "gift-1", months: 2, requiresCard: false } });
		expect(await startCardGift(code)).toEqual({ ok: false, code: "FAILED" });
		mocks.check.mockResolvedValue({ ok: false, code: "ALREADY_PRO" });
		expect(await startCardGift(code)).toEqual({ ok: false, code: "ALREADY_PRO" });
		mocks.check.mockRejectedValue(new Error("database"));
		expect(await startCardGift(code)).toEqual({ ok: false, code: "FAILED" });
		expect(await startCardGift("x".repeat(41))).toEqual({ ok: false, code: "NOT_FOUND" });
	});
});
