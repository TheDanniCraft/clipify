import type { BillingCycle } from "./creemCatalog";

/** How much a coupon takes off, and for how many months. Without months it lasts as long as the plan. */
export type CampaignDiscount = { percent: number | null; amount: number; months: number | null };
/** A running campaign from the CMS, ready to show. */
export type Campaign = {
	slug: string;
	title: string;
	text: string;
	buttonLabel: string;
	/** An emoji, or the address of a drawing. */
	icon: string | null;
	endAt: string | null;
	code: string | null;
	href: string;
	/** It invites people to give Pro away instead of buying it for themselves. */
	isAboutGifts: boolean;
	discount: Record<BillingCycle, CampaignDiscount | null> | null;
};
/** Every place shows the most important campaign that wants to be there. */
export type ActiveCampaigns = { landing: Campaign | null; pricing: Campaign | null; dashboard: Campaign | null; /** The themes people can choose for gifts, besides the classic one. */ giftThemes: string[] };
export const NO_CAMPAIGNS: ActiveCampaigns = { landing: null, pricing: null, dashboard: null, giftThemes: [] };

type Price = { amount: number | null; currency: string };

function discountLength(months: number | null, cycle: BillingCycle) {
	if (months === null) return null;
	const count = cycle === "yearly" ? Math.ceil(months / 12) : months;
	const unit = cycle === "yearly" ? "year" : "month";
	return count <= 1 ? `for the first ${unit}` : `for the first ${count} ${unit}s`;
}

/** The price with the coupon, or null when the campaign doesn't make this plan cheaper. */
export function campaignPrice(campaign: Pick<Campaign, "discount"> | null | undefined, price: Price | null | undefined, cycle: BillingCycle): { formatted: string; note: string | null } | null {
	const discount = campaign?.discount?.[cycle];
	if (!discount || !price?.amount) return null;
	const full = Math.round(price.amount * 100);
	const reduced = Math.max(0, discount.percent === null ? full - discount.amount : Math.round(full * (1 - discount.percent / 100)));
	if (reduced >= full) return null;
	return { formatted: new Intl.NumberFormat("en", { style: "currency", currency: price.currency }).format(reduced / 100), note: discountLength(discount.months, cycle) };
}
