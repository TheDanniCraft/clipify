/** Long enough for a greeting card. */
export const GIFT_MESSAGE_LENGTH = 200;
export const giftLength = (months: number) => (months === 1 ? "1 month" : `${months} months`);

/** What a longer gift saves: whole months where they add up, for example 12 months for the price of 10, otherwise percent. */
export function giftSaving({ months, savings }: Pick<GiftOption, "months" | "savings">) {
	const off = Math.round((months * savings) / 100);
	return off ? `${giftLength(off)} off` : savings ? `Save ${savings}%` : null;
}

export type GiftPeriod = { startsAt: string; endsAt: string };
/** A gift as its sender sees it. It says whether the gift was claimed, but not by whom. */
export type SentGift = { code: string; url: string; months: number; message: string; theme: string; isClaimed: boolean };
/** A free gift someone may still give. */
export type FreeGift = { id: string; months: number };
export type GiftOption = { months: number; formatted: string; perMonth: string; /** Percent less than the same time bought month by month. */ savings: number };
export type OwnGifts = { free: FreeGift[]; gifts: SentGift[]; options: GiftOption[]; /** The themes to choose from. The first one is chosen at the start. */ themes: string[] };
export type OpenGiftProblem = "SIGNED_OUT" | "NOT_FOUND" | "OWN_GIFT" | "NOT_PAID" | "ENDED" | "ALREADY_OPENED" | "ALREADY_PRO" | "ONE_PER_PERSON" | "NOT_ALLOWED" | "FAILED";

/** Opens the gift window from anywhere in the dashboard, optionally with one of the free gifts. */
export const OPEN_GIFT_WINDOW_EVENT = "clipify:open-gift-window";
export const openGiftWindow = (freeGiftId?: string) => window.dispatchEvent(new CustomEvent(OPEN_GIFT_WINDOW_EVENT, { detail: { freeGiftId } }));
/** Sent when a new gift was packed, so lists of gifts can load again. */
export const GIFTS_CHANGED_EVENT = "clipify:gifts-changed";
