/** @jest-environment node */
const get = jest.fn();
const configured = jest.fn();
jest.mock("@/server/creem/client", () => ({ isCreemConfigured: () => configured(), getCreem: () => ({ discounts: { get } }) }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemProduct: async (_: string, cycle: string) => ({ productId: `prod_${cycle}` }) }));

import { clearCouponCacheForTests, resolveCouponDiscount } from "@/server/creem/discounts";

const coupon = { status: "active", type: "percentage", percentage: 50, duration: "once" };
const half = { percent: 50, amount: 0, months: 1 };

beforeEach(() => {
	jest.resetAllMocks();
	jest.spyOn(console, "warn").mockImplementation(() => {});
	clearCouponCacheForTests();
	configured.mockReturnValue(true);
});

describe("what a coupon takes off", () => {
	it.each([
		["a percentage once", {}, { monthly: half, yearly: half }],
		["an amount for some months", { type: "fixed", amount: 100, duration: "repeating", durationInMonths: 3 }, { monthly: { percent: null, amount: 100, months: 3 }, yearly: { percent: null, amount: 100, months: 3 } }],
		["for good", { duration: "forever" }, { monthly: { ...half, months: null }, yearly: { ...half, months: null } }],
		["only for the yearly plan", { appliesToProducts: ["prod_yearly"] }, { monthly: null, yearly: half }],
		["for other products", { appliesToProducts: ["prod_runner"] }, null],
		["switched off", { status: "draft" }, null],
		["expired", { expiryDate: new Date("2020-01-01") }, null],
		["used up", { maxRedemptions: 5, redeemCount: 5 }, null],
		["without a value", { percentage: undefined }, null],
	])("reads %s", async (_, changes, expected) => {
		get.mockResolvedValue({ ...coupon, ...changes });
		expect(await resolveCouponDiscount("XMAS")).toEqual(expected);
		expect(get).toHaveBeenCalledWith({ discountCode: "XMAS" });
	});

	it("remembers the answer, and asks sooner again after a failure", async () => {
		get.mockRejectedValueOnce(new Error("creem"));
		expect(await resolveCouponDiscount("XMAS", 0)).toBeNull();
		get.mockResolvedValue(coupon);
		expect(await resolveCouponDiscount("XMAS", 59_000)).toBeNull();
		expect(await resolveCouponDiscount("XMAS", 61_000)).not.toBeNull();
		await resolveCouponDiscount("XMAS", 300_000);
		expect(get).toHaveBeenCalledTimes(2);
	});

	it("says nothing without Creem", async () => {
		configured.mockReturnValue(false);
		expect(await resolveCouponDiscount("XMAS")).toBeNull();
		expect(get).not.toHaveBeenCalled();
	});
});
