import "server-only";

import { unstable_cache } from "next/cache";
import { NO_CAMPAIGNS, type ActiveCampaigns, type Campaign } from "@lib/campaigns";
import { isGiftTheme } from "@lib/giftThemes";
import { svgAddress } from "@lib/svg";
import { getPocketBaseAuthToken, getPocketBaseUrl } from "@lib/pocketbaseAuth";
import { resolveCouponDiscount } from "@/server/creem/discounts";

/** A record of the CMS collection "campaigns". Everything people see of a campaign is in here. */
export type CampaignRecord = {
	id: string;
	name?: string;
	slug?: string;
	isEnabled?: boolean;
	startAt?: string;
	endAt?: string;
	priority?: number;
	title?: string;
	text?: string;
	buttonLabel?: string;
	/** An emoji, or the code of an SVG. */
	icon?: string;
	offerCode?: string;
	places?: string[];
	/** Themes from the code, by their id. */
	giftThemes?: string[];
};

const CACHE_SECONDS = 60;
const TIMEOUT_MS = 5_000;

async function requestRecords(baseUrl: string, isRetry = false): Promise<CampaignRecord[]> {
	const token = await getPocketBaseAuthToken({ forceRefresh: isRetry });
	if (!token) throw new Error("no access to the CMS");
	const url = new URL("/api/collections/campaigns/records?perPage=200&sort=-priority,-startAt", baseUrl);
	const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
	if ((response.status === 401 || response.status === 403) && !isRetry) return requestRecords(baseUrl, true);
	if (!response.ok) throw new Error(`the CMS answered ${response.status}`);
	const { items } = (await response.json()) as { items?: CampaignRecord[] };
	return items ?? [];
}

// A failed request throws, so Next.js keeps the campaigns it already has.
const loadRecords = unstable_cache((baseUrl: string) => requestRecords(baseUrl), ["campaigns"], { revalidate: CACHE_SECONDS });
let retryAt = 0;

/** Campaigns are decoration: when the CMS is slow or down, every page works without them. */
async function readRecords(): Promise<CampaignRecord[]> {
	const baseUrl = getPocketBaseUrl();
	if (!baseUrl || Date.now() < retryAt) return [];
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const timeout = new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error("the CMS took too long")), TIMEOUT_MS);
		});
		return await Promise.race([loadRecords(baseUrl), timeout]);
	} catch (error) {
		retryAt = Date.now() + CACHE_SECONDS * 1000;
		console.warn("[campaigns] not available", { error: error instanceof Error ? error.message : String(error) });
		return [];
	} finally {
		clearTimeout(timer);
	}
}

export function isRunning({ isEnabled, startAt, endAt }: CampaignRecord, now: Date) {
	return Boolean(isEnabled && startAt && new Date(startAt) <= now && (!endAt || new Date(endAt) > now));
}

function toIcon(icon = "") {
	const text = icon.trim();
	return text.startsWith("<") ? svgAddress(text, 20_000) : text.slice(0, 16) || null;
}

function toCampaign(record: CampaignRecord): Campaign | null {
	const slug = record.slug?.trim();
	const title = record.title?.trim();
	if (!slug || !title) return null;
	const code = record.offerCode?.trim().toUpperCase() || null;
	const isAboutGifts = !code && Boolean(record.places?.includes("gifts"));
	const href = code ? `/redeem?${new URLSearchParams({ code, redirect: "/login", campaign: slug })}` : isAboutGifts ? "/gift" : "/login";
	return { slug, title, text: record.text?.trim() ?? "", buttonLabel: record.buttonLabel?.trim() || (isAboutGifts ? "Give a present" : "Get Pro"), icon: toIcon(record.icon), endAt: record.endAt || null, code, href, isAboutGifts, discount: null };
}

export async function getActiveCampaigns(now = new Date()): Promise<ActiveCampaigns> {
	const running = (await readRecords()).filter((record) => isRunning(record, now));
	if (!running.length) return NO_CAMPAIGNS;
	const at = (place: string) => {
		const record = running.find((candidate) => candidate.places?.includes(place) && toCampaign(candidate));
		return record ? toCampaign(record) : null;
	};
	const pricing = at("pricing");
	return {
		landing: at("landing"),
		pricing: pricing?.code ? { ...pricing, discount: await resolveCouponDiscount(pricing.code) } : pricing,
		dashboard: at("dashboard"),
		giftThemes:
			running
				.filter((record) => record.places?.includes("gifts"))
				.map((record) => (record.giftThemes ?? []).filter(isGiftTheme))
				.find((themes) => themes.length) ?? [],
	};
}
