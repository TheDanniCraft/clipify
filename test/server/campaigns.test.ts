/** @jest-environment node */
const token = jest.fn();
const baseUrl = jest.fn();
const coupon = jest.fn();
jest.mock("next/cache", () => ({ unstable_cache: (load: (...args: unknown[]) => unknown) => load }));
jest.mock("@lib/pocketbaseAuth", () => ({ getPocketBaseAuthToken: (...args: unknown[]) => token(...args), getPocketBaseUrl: () => baseUrl() }));
jest.mock("@/server/creem/discounts", () => ({ resolveCouponDiscount: (code: string) => coupon(code) }));

import type { CampaignRecord } from "@/server/campaigns";
import { NO_CAMPAIGNS } from "@lib/campaigns";

const now = new Date("2026-12-25T12:00:00Z");
const discount = { monthly: null, yearly: { percent: 50, amount: 0, months: 1 } };
const record = (changes: Partial<CampaignRecord>): CampaignRecord => ({ id: "1", name: "Christmas", slug: "christmas", isEnabled: true, startAt: "2026-12-24 23:00:00.000Z", endAt: "2027-01-06 23:00:00.000Z", priority: 0, title: "Merry Christmas", text: "", buttonLabel: "", icon: "🎄", offerCode: "", places: ["gifts"], giftThemes: ["christmas", "christmas-fireplace"], ...changes });
const request = jest.fn();
const answer = (items: CampaignRecord[]) => request.mockResolvedValue({ ok: true, status: 200, json: async () => ({ items }) });
const load = async () => {
	jest.resetModules();
	return import("@/server/campaigns");
};

beforeEach(() => {
	jest.resetAllMocks();
	jest.spyOn(console, "warn").mockImplementation(() => {});
	global.fetch = request as never;
	token.mockResolvedValue("token");
	baseUrl.mockReturnValue("https://cms.example.com");
	coupon.mockResolvedValue(discount);
});

describe("campaigns", () => {
	it("shows a campaign with only a coupon code, without anything about gifts", async () => {
		answer([record({ slug: "spring", title: "Spring sale", offerCode: " spring50 ", places: ["landing", "pricing", "dashboard"], giftThemes: [] })]);
		const { getActiveCampaigns } = await load();
		const campaigns = await getActiveCampaigns(now);
		expect(campaigns.pricing).toMatchObject({ title: "Spring sale", code: "SPRING50", isAboutGifts: false, buttonLabel: "Get Pro", href: "/redeem?code=SPRING50&redirect=%2Flogin&campaign=spring", discount });
		expect(campaigns.landing?.slug).toBe("spring");
		expect(campaigns.dashboard?.slug).toBe("spring");
		expect(campaigns.giftThemes).toEqual([]);
	});

	it.each([
		["🎄", "🎄"],
		[' <svg viewBox="0 0 8 8"><path d="M0 0h8"/></svg> ', `data:image/svg+xml,${encodeURIComponent('<svg viewBox="0 0 8 8"><path d="M0 0h8"/></svg>')}`],
		["<img src=x>", null],
		["", null],
	])("shows an icon that is an emoji or a drawing: %s", async (icon, shown) => {
		answer([record({ icon, places: ["landing"] })]);
		expect((await (await load()).getActiveCampaigns(now)).landing?.icon).toBe(shown);
	});

	it("offers a gift campaign for gifts only", async () => {
		answer([record({})]);
		expect(await (await load()).getActiveCampaigns(now)).toEqual({ ...NO_CAMPAIGNS, giftThemes: ["christmas", "christmas-fireplace"] });
		answer([record({ places: ["dashboard", "gifts"], text: " Hi " })]);
		expect((await (await load()).getActiveCampaigns(now)).dashboard).toMatchObject({ isAboutGifts: true, href: "/gift", buttonLabel: "Give a present", text: "Hi" });
		expect(coupon).not.toHaveBeenCalled();
	});

	it("gives every place the most important campaign that wants it", async () => {
		answer([record({ slug: "first", places: ["pricing"] }), record({ slug: "untitled", title: " ", places: ["landing"] }), record({ slug: "second", places: ["pricing", "landing"] })]);
		expect(await (await load()).getActiveCampaigns(now)).toMatchObject({ pricing: { slug: "first", href: "/login", discount: null }, landing: { slug: "second" }, dashboard: null });
		expect(String(request.mock.calls[0][0])).toContain("sort=-priority,-startAt");
	});

	it.each([
		["switched off", { isEnabled: false }],
		["not started", { startAt: "2026-12-26 00:00:00.000Z" }],
		["over", { endAt: "2026-12-25 12:00:00.000Z" }],
		["without a start", { startAt: "" }],
	])("hides a campaign that is %s", async (_, changes) => {
		answer([record(changes)]);
		const { getActiveCampaigns } = await load();
		expect(await getActiveCampaigns(now)).toEqual(NO_CAMPAIGNS);
	});

	it("offers only themes that exist, from the most important gift campaign that has some", async () => {
		answer([record({ places: ["landing"], giftThemes: ["valentine"] }), record({ giftThemes: undefined }), record({ giftThemes: ["gone", "valentine"] }), record({})]);
		expect((await (await load()).getActiveCampaigns(now)).giftThemes).toEqual(["valentine"]);
	});

	it("runs without an end", async () => {
		answer([record({ endAt: "" })]);
		expect((await (await load()).getActiveCampaigns(now)).giftThemes).toEqual(["christmas", "christmas-fireplace"]);
	});

	it("signs in again once when the CMS rejects the token", async () => {
		request.mockResolvedValueOnce({ ok: false, status: 403 });
		request.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ items: [record({})] }) });
		expect((await (await load()).getActiveCampaigns(now)).giftThemes).toEqual(["christmas", "christmas-fireplace"]);
		expect(token.mock.calls).toEqual([[{ forceRefresh: false }], [{ forceRefresh: true }]]);
	});

	it.each([
		["is down", () => request.mockRejectedValue(new Error("refused"))],
		["answers with an error", () => request.mockResolvedValue({ ok: false, status: 500 })],
		["keeps rejecting the token", () => request.mockResolvedValue({ ok: false, status: 401 })],
		["gives no access", () => token.mockResolvedValue(null)],
		["is not set up", () => baseUrl.mockReturnValue(null)],
	])("works without campaigns when the CMS %s", async (_, change) => {
		change();
		const { getActiveCampaigns } = await load();
		expect(await getActiveCampaigns(now)).toEqual(NO_CAMPAIGNS);
		expect(request.mock.calls.length).toBeLessThanOrEqual(2);
	});

	it("doesn't wait for a slow CMS, and leaves it alone for a minute", async () => {
		jest.useFakeTimers();
		try {
			request.mockReturnValue(new Promise(() => {}));
			const { getActiveCampaigns } = await load();
			const campaigns = getActiveCampaigns(now);
			await jest.advanceTimersByTimeAsync(5_000);
			expect(await campaigns).toEqual(NO_CAMPAIGNS);
			await getActiveCampaigns(now);
			expect(request).toHaveBeenCalledTimes(1);
			jest.setSystemTime(Date.now() + 60_000);
			answer([record({})]);
			expect((await getActiveCampaigns(now)).giftThemes).toEqual(["christmas", "christmas-fireplace"]);
		} finally {
			jest.useRealTimers();
		}
	});
});
