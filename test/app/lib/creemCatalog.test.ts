/** @jest-environment node */
import { CREEM_PRODUCTS, EARLY_SUPPORTER_DISCOUNT_MINOR, earlySupporterPriceMinor, migrationCheckoutPricing } from "@lib/creemCatalog";

describe("Creem catalog", () => {
	it("sells Pro as one monthly and one yearly product", () => {
		expect(CREEM_PRODUCTS.map((spec) => [spec.externalId, spec.price])).toEqual([
			["clipify_pro_monthly", 299],
			["clipify_pro_yearly", 2999],
		]);
	});

	it("derives the early supporter price from the standard price and the discount", () => {
		expect(EARLY_SUPPORTER_DISCOUNT_MINOR).toEqual({ monthly: 99, yearly: 999 });
		expect(earlySupporterPriceMinor("monthly")).toBe(200);
		expect(earlySupporterPriceMinor("yearly")).toBe(2000);
	});

	it("checks out early supporters on the standard product with the discount code for their cycle", () => {
		const env = { CREEM_EARLY_SUPPORTER_MONTHLY_CODE: "EARLY-M", CREEM_EARLY_SUPPORTER_YEARLY_CODE: "EARLY-Y" };
		expect(migrationCheckoutPricing({ legacyPrice: true, cycle: "yearly" }, env)).toEqual({ externalId: "clipify_pro_yearly", discountCode: "EARLY-Y" });
		expect(migrationCheckoutPricing({ legacyPrice: true, cycle: "monthly" }, env)).toEqual({ externalId: "clipify_pro_monthly", discountCode: "EARLY-M" });
		expect(migrationCheckoutPricing({ legacyPrice: false, cycle: "monthly" }, env)).toEqual({ externalId: "clipify_pro_monthly", discountCode: undefined });
	});

	it("refuses an early supporter checkout when the discount code isn't configured", () => {
		expect(() => migrationCheckoutPricing({ legacyPrice: true, cycle: "monthly" }, {})).toThrow("CREEM_EARLY_SUPPORTER_MONTHLY_CODE");
	});
});
