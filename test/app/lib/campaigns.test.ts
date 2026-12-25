import { campaignPrice, type CampaignDiscount } from "@lib/campaigns";

const price = { amount: 2.99, currency: "EUR" };
const campaign = (discount: Partial<CampaignDiscount>) => {
	const full = { percent: null, amount: 0, months: null, ...discount };
	return { discount: { monthly: full, yearly: full } };
};

describe("the price during a campaign", () => {
	it.each([
		["half price for the first month", { percent: 50, months: 1 }, "monthly", "€1.50", "for the first month"],
		["half price for the first year", { percent: 50, months: 1 }, "yearly", "€1.50", "for the first year"],
		["one euro off for three months", { amount: 100, months: 3 }, "monthly", "€1.99", "for the first 3 months"],
		["two years", { percent: 10, months: 24 }, "yearly", "€2.69", "for the first 2 years"],
		["for good", { percent: 10 }, "monthly", "€2.69", null],
		["never below zero", { amount: 500 }, "monthly", "€0.00", null],
	] as const)("shows %s", (_, discount, cycle, formatted, note) => {
		expect(campaignPrice(campaign(discount), price, cycle)).toEqual({ formatted, note });
	});

	it("stays the normal one without a real discount", () => {
		expect(campaignPrice(null, price, "monthly")).toBeNull();
		expect(campaignPrice({ discount: null }, price, "monthly")).toBeNull();
		expect(campaignPrice({ discount: { monthly: null, yearly: null } }, price, "monthly")).toBeNull();
		expect(campaignPrice(campaign({}), price, "monthly")).toBeNull();
		expect(campaignPrice(campaign({ percent: 50 }), { amount: null, currency: "EUR" }, "monthly")).toBeNull();
	});
});
