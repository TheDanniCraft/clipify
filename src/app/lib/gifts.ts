import { GIFT_THEMES, type GiftTheme } from "./giftThemes";

export const DEFAULT_GIFT_THEME: GiftTheme = "classic";
export const ALL_GIFT_THEMES = Object.keys(GIFT_THEMES) as GiftTheme[];
/** The theme with this name, or null when Clipify doesn't know it. */
export const toGiftTheme = (value: unknown): GiftTheme | null => (typeof value === "string" && Object.hasOwn(GIFT_THEMES, value) ? (value as GiftTheme) : null);
/** The running gift campaign from the CMS. Its own words replace the ones of the theme. */
export type GiftCampaign = { theme: GiftTheme; title: string | null; text: string | null };

/** Long enough for a greeting card. */
export const GIFT_MESSAGE_LENGTH = 200;
export const giftLength = (months: number) => (months === 1 ? "1 month" : `${months} months`);

export type GiftPeriod = { startsAt: string; endsAt: string };
/** A gift as its sender sees it. It says whether the gift was claimed, but not by whom. */
export type SentGift = { url: string; months: number; message: string; theme: GiftTheme; isClaimed: boolean };
/** A free gift someone may still give. Without a theme they choose one themselves. */
export type FreeGift = { id: string; months: number; theme: GiftTheme | null };
export type GiftOption = { months: number; formatted: string };
export type OwnGifts = { free: FreeGift[]; gifts: SentGift[]; options: GiftOption[]; campaign: GiftCampaign | null };
export type OpenGiftProblem = "SIGNED_OUT" | "NOT_FOUND" | "OWN_GIFT" | "NOT_PAID" | "ENDED" | "ALREADY_OPENED" | "ALREADY_PRO" | "ONE_PER_PERSON" | "NOT_ALLOWED" | "FAILED";
