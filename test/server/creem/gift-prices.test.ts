/** @jest-environment node */
const prices: Record<string, number> = {};
jest.mock("server-only", () => ({}));
jest.mock("@/server/creem/client", () => ({ isCreemConfigured: () => true, findCreemProductByExternalId: async (id: string) => (prices[id] ? { id: `prod_${id}`, price: prices[id], currency: "EUR" } : null) }));

import { clearCreemCatalogCacheForTests, resolveCreemGifts } from "@/server/creem/catalog";
import { CREEM_GIFT_PRODUCTS } from "@lib/creemCatalog";

beforeEach(() => {
	clearCreemCatalogCacheForTests();
	for (const { externalId, price } of CREEM_GIFT_PRODUCTS) prices[externalId] = price;
});

it("compares longer gifts with the same time bought month by month", async () => {
	expect((await resolveCreemGifts()).map(({ months, formatted, regular, savings }) => [months, formatted, regular, savings])).toEqual([
		[1, "€2.99", null, 0],
		[3, "€7.49", "€8.97", 16],
		[12, "€29.99", "€35.88", 16],
	]);
});

it("never crosses out a price that isn't higher, or that can't be compared", async () => {
	prices.clipify_pro_gift_3_months = 897;
	expect((await resolveCreemGifts())[1]).toMatchObject({ regular: null, savings: 0 });
	clearCreemCatalogCacheForTests();
	delete prices.clipify_pro_gift_1_month;
	expect((await resolveCreemGifts()).map(({ regular }) => regular)).toEqual([null, null]);
});
