/** @jest-environment node */
import { BillingProduct } from "@types";
import { resolvePublicPricing } from "@/server/publicPricing";

const getMigrationSettings = jest.fn();
const isCreemCheckoutEnabled = jest.fn();
jest.mock("server-only", () => ({}), { virtual: true });
jest.mock("@/server/billing-migration/settings", () => ({ getMigrationSettings: () => getMigrationSettings(), isCreemCheckoutEnabled: () => isCreemCheckoutEnabled() }));

const stripe = { monthly: { amount: 2, currency: "EUR", formatted: "€2.00" }, yearly: { amount: 20, currency: "EUR", formatted: "€20.00" } };
const creem = { monthly: { amount: 2.99, currency: "EUR", formatted: "€2.99" }, yearly: { amount: 29.99, currency: "EUR", formatted: "€29.99" } };
jest.mock("@/server/billingCatalog", () => ({ resolveBillingCatalog: async () => ({ [BillingProduct.Pro]: stripe }) }));
jest.mock("@/server/creem/catalog", () => ({ resolveCreemDisplayPrices: async () => creem }));

describe("public pricing follows the checkout new customers reach", () => {
	it("shows Creem prices once every new checkout goes through Creem", async () => {
		isCreemCheckoutEnabled.mockReturnValue(true);
		getMigrationSettings.mockResolvedValue({ creemRolloutPercent: 100 });
		await expect(resolvePublicPricing()).resolves.toEqual({ pro: creem });
	});

	it("keeps Stripe prices during a partial rollout", async () => {
		isCreemCheckoutEnabled.mockReturnValue(true);
		getMigrationSettings.mockResolvedValue({ creemRolloutPercent: 50 });
		await expect(resolvePublicPricing()).resolves.toEqual({ pro: stripe });
	});

	it("still shows the Creem price when the rollout can't be read", async () => {
		const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
		isCreemCheckoutEnabled.mockReturnValue(true);
		getMigrationSettings.mockRejectedValue(new Error("DATABASE_UNAVAILABLE"));
		await expect(resolvePublicPricing()).resolves.toEqual({ pro: creem });
		expect(log).toHaveBeenCalled();
		log.mockRestore();
	});

	it("keeps Stripe prices without Creem and does not read the rollout", async () => {
		getMigrationSettings.mockClear();
		isCreemCheckoutEnabled.mockReturnValue(false);
		await expect(resolvePublicPricing()).resolves.toEqual({ pro: stripe });
		expect(getMigrationSettings).not.toHaveBeenCalled();
	});
});
