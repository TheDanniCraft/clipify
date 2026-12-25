/** Long enough for a greeting card. */
export const GIFT_MESSAGE_LENGTH = 200;
export const giftLength = (months: number) => (months === 1 ? "1 month" : `${months} months`);

export type GiftPeriod = { startsAt: string; endsAt: string };
/** A gift as its sender sees it. It says whether the gift was claimed, but not by whom. */
export type SentGift = { code: string; url: string; months: number; message: string; theme: string; isClaimed: boolean };
/** A free gift someone may still give. */
export type FreeGift = { id: string; months: number };
export type GiftOption = { months: number; formatted: string; /** Percent less than the same time bought month by month. */ savings: number };
export type OwnGifts = { free: FreeGift[]; gifts: SentGift[]; options: GiftOption[]; /** The themes to choose from. The first one is chosen at the start. */ themes: string[] };
export type OpenGiftProblem = "SIGNED_OUT" | "NOT_FOUND" | "OWN_GIFT" | "NOT_PAID" | "ENDED" | "ALREADY_OPENED" | "ALREADY_PRO" | "ONE_PER_PERSON" | "NOT_ALLOWED" | "FAILED";
