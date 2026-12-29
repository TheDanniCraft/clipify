/** Long enough for a greeting card. */
export const GIFT_MESSAGE_LENGTH = 200;
export const giftLength = (months: number) => (months === 1 ? "1 month" : `${months} months`);

/** What a longer gift saves: in months or two weeks where that adds up, otherwise in percent. */
export function giftSaving({ months, savings }: Pick<GiftOption, "months" | "savings">) {
	const off = (months * savings) / 100;
	const whole = Math.round(off);
	if (whole && Math.abs(off - whole) < 0.1) return `${giftLength(whole)} off`;
	if (Math.abs(off - 0.5) < 0.05) return "2 weeks off";
	return savings ? `Save ${savings}%` : null;
}

export type GiftPeriod = { startsAt: string; endsAt: string };
/** A gift as its sender sees it. It says whether the gift was claimed, but not by whom. */
export type SentGift = { code: string; url: string; months: number; message: string; theme: string; isClaimed: boolean };
/** A free gift someone may still give. */
export type FreeGift = { id: string; months: number };
export type GiftOption = { months: number; formatted: string; /** What the same time costs month by month, when that is more. */ regular: string | null; /** Percent less than the same time bought month by month. */ savings: number };
export type OwnGifts = { free: FreeGift[]; gifts: SentGift[]; options: GiftOption[]; /** The themes to choose from. The first one is chosen at the start. */ themes: string[] };
export type OpenGiftProblem = "SIGNED_OUT" | "NOT_FOUND" | "OWN_GIFT" | "NOT_PAID" | "ENDED" | "ALREADY_OPENED" | "ALREADY_PRO" | "ONE_PER_PERSON" | "NOT_ALLOWED" | "FAILED";

/** Opens the gift window from anywhere in the dashboard, optionally with one of the free gifts. */
export const OPEN_GIFT_WINDOW_EVENT = "clipify:open-gift-window";
export const openGiftWindow = (freeGiftId?: string) => window.dispatchEvent(new CustomEvent(OPEN_GIFT_WINDOW_EVENT, { detail: { freeGiftId } }));
/** Sent when a new gift was packed, so lists of gifts can load again. */
export const GIFTS_CHANGED_EVENT = "clipify:gifts-changed";
