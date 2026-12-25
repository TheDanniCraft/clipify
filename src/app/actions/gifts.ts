"use server";

import { z } from "zod";
import { validateAuth } from "@actions/auth";
import { tryRateLimit } from "@actions/rateLimit";
import { getBaseUrl } from "@actions/utils";
import { ownsCreator } from "@/auth/creator-ownership";
import { resolveCreemGifts, resolveCreemProduct } from "@/server/creem/catalog";
import { createCreemCheckout } from "@/server/creem/client";
import { checkCardGift, createUnpaidGift, listFreeGifts, listSentGifts, openGift, redeemFreeGift, replaceGiftLink } from "@/server/gifts";
import { GIFT_MESSAGE_LENGTH, type GiftPeriod, type OpenGiftProblem, type OwnGifts, type SentGift } from "@lib/gifts";
import { CLASSIC_THEME, isGiftTheme } from "@lib/giftThemes";
import { getActiveCampaigns } from "@/server/campaigns";
import { captureUnexpectedError } from "@lib/sentryServer";
import { BillingProduct } from "@types";

type Viewer = Exclude<Awaited<ReturnType<typeof validateAuth>>, false>;
/** Gifts belong to the creator, not to their team or an admin who views the account. */
const isCreator = async (user: Viewer) => !("adminView" in user && user.adminView) && (await ownsCreator(user.id));

const toSentGift = (gift: { code: string; months: number; message: string | null; theme: string; uses: number }, base: URL | string): SentGift => ({ code: gift.code, url: new URL(`/gift/${gift.code}`, base).toString(), months: gift.months, message: gift.message ?? "", theme: gift.theme, isClaimed: gift.uses > 0 });

export async function getOwnGifts(): Promise<OwnGifts> {
	const user = await validateAuth();
	if (!user || !(await isCreator(user))) return { free: [], gifts: [], options: [], themes: [] };
	const [free, gifts, options, base, { giftThemes }] = await Promise.all([
		listFreeGifts(user.id),
		listSentGifts(user.id),
		resolveCreemGifts().catch((error) => {
			captureUnexpectedError(error, "gifts", "options");
			return [];
		}),
		getBaseUrl(),
		getActiveCampaigns(),
	]);
	return {
		free,
		gifts: gifts.map((gift) => toSentGift(gift, base)),
		options: options.map(({ months, formatted, perMonth, savings }) => ({ months, formatted, perMonth, savings })),
		themes: [...new Set([...giftThemes, CLASSIC_THEME.id])],
	};
}

const isMessage = (value: unknown): value is string => typeof value === "string" && value.length <= GIFT_MESSAGE_LENGTH;

/** Packs one free gift: it gets its link, and the message can't be changed anymore. */
export async function createFreeGift(id: string, theme: string, message: string): Promise<SentGift | null> {
	if (!z.uuid().safeParse(id).success || !isGiftTheme(theme) || !isMessage(message)) return null;
	const user = await validateAuth();
	if (!user || !(await isCreator(user)) || !(await tryRateLimit({ key: "gift-free", points: 10, duration: 60, identifier: user.id })).success) return null;
	try {
		const gift = await redeemFreeGift(user.id, id, { theme, message: message.trim() });
		return gift && toSentGift(gift, await getBaseUrl());
	} catch (error) {
		captureUnexpectedError(error, "gifts", "free");
		return null;
	}
}

/** Makes a new link for a gift nobody opened yet, for example when the old one got into the wrong hands. */
export async function renewGiftLink(code: string): Promise<SentGift | null> {
	if (typeof code !== "string" || code.length > 40) return null;
	const user = await validateAuth();
	if (!user || !(await isCreator(user)) || !(await tryRateLimit({ key: "gift-link", points: 10, duration: 60, identifier: user.id })).success) return null;
	try {
		const gift = await replaceGiftLink(user.id, code);
		return gift && toSentGift(gift, await getBaseUrl());
	} catch (error) {
		captureUnexpectedError(error, "gifts", "link");
		return null;
	}
}

/** Opens the checkout for one gift. Afterwards the buyer packs the gift on its page and gets the link there. */
export async function buyGift(months: number, theme: string, message: string): Promise<{ ok: true; url: string } | { ok: false }> {
	if (!isGiftTheme(theme) || !isMessage(message)) return { ok: false };
	const user = await validateAuth();
	if (!user || !(await isCreator(user)) || !(await tryRateLimit({ key: "gift-checkout", points: 10, duration: 600, identifier: user.id })).success) return { ok: false };
	try {
		const product = (await resolveCreemGifts()).find((option) => option.months === months);
		if (!product) return { ok: false };
		const gift = await createUnpaidGift(user.id, product.months, { theme, message: message.trim() });
		const checkout = await createCreemCheckout({
			productId: product.productId,
			requestId: `gift_${gift.id}`,
			email: user.email,
			successUrl: new URL(`/gift/${gift.code}?paid=1`, await getBaseUrl()).toString(),
			metadata: { product: "pro_gift", giftId: gift.id, userId: user.id },
		});
		if (!checkout.checkoutUrl) throw new Error("Creem returned no checkout URL");
		return { ok: true, url: checkout.checkoutUrl };
	} catch (error) {
		captureUnexpectedError(error, "gifts", "checkout");
		return { ok: false };
	}
}

export async function openGiftAction(code: string): Promise<{ ok: true; period: GiftPeriod | null } | { ok: false; code: OpenGiftProblem }> {
	if (typeof code !== "string" || code.length > 40) return { ok: false, code: "NOT_FOUND" };
	const user = await validateAuth();
	if (!user) return { ok: false, code: "SIGNED_OUT" };
	if (!(await isCreator(user))) return { ok: false, code: "NOT_ALLOWED" };
	if (!(await tryRateLimit({ key: "gift-open", points: 10, duration: 60, identifier: user.id })).success) return { ok: false, code: "FAILED" };
	try {
		return await openGift(code, user.id);
	} catch (error) {
		captureUnexpectedError(error, "gifts", "open");
		return { ok: false, code: "FAILED" };
	}
}

/** Opens a gift that needs a card: a free trial in Creem that renews monthly until it is cancelled. */
export async function startCardGift(code: string): Promise<{ ok: true; url: string } | { ok: false; code: OpenGiftProblem }> {
	if (typeof code !== "string" || code.length > 40) return { ok: false, code: "NOT_FOUND" };
	const user = await validateAuth();
	if (!user) return { ok: false, code: "SIGNED_OUT" };
	if (!(await isCreator(user))) return { ok: false, code: "NOT_ALLOWED" };
	if (!(await tryRateLimit({ key: "gift-open", points: 10, duration: 60, identifier: user.id })).success) return { ok: false, code: "FAILED" };
	try {
		const result = await checkCardGift(code, user.id);
		if (!result.ok) return result;
		if (!result.gift.requiresCard) return { ok: false, code: "FAILED" };
		const product = await resolveCreemProduct(BillingProduct.Pro, "monthly");
		const checkout = await createCreemCheckout({
			productId: product.productId,
			requestId: `card_gift_${result.gift.id}_${user.id}_${Date.now()}`,
			email: user.email,
			successUrl: new URL("/dashboard/settings?tab=billing&checkout=success", await getBaseUrl()).toString(),
			trialPeriodDays: result.gift.months * 30,
			metadata: { userId: user.id, cardGiftId: result.gift.id, source: "gift", billingCycle: "monthly", products: BillingProduct.Pro },
		});
		if (!checkout.checkoutUrl) throw new Error("Creem returned no checkout URL");
		return { ok: true, url: checkout.checkoutUrl };
	} catch (error) {
		captureUnexpectedError(error, "gifts", "card-checkout");
		return { ok: false, code: "FAILED" };
	}
}
