import { socialPreview } from "@lib/socialPreview";
import HomePageClient from "./HomePageClient";
import type { Metadata } from "next";
import { getActiveCampaigns } from "@/server/campaigns";
import { resolvePublicPricing } from "@/server/publicPricing";

export const dynamic = "force-dynamic";

const title = "Twitch Clip Player for OBS Break Screens | Clipify";
const description = "Turn your Twitch highlights into a BRB or Starting Soon screen. Choose clips, add an OBS overlay, or export highlights for sharing. Start with Clipify Free.";

export const metadata: Metadata = {
	title,
	description,
	alternates: { canonical: "https://clipify.us/" },
	openGraph: { ...socialPreview, title, description, url: "https://clipify.us/", siteName: "Clipify", type: "website" },
	twitter: { card: "summary_large_image", title, description },
};

export default async function Home() {
	const [campaigns, pricing] = await Promise.all([getActiveCampaigns(), resolvePublicPricing()]);

	return <HomePageClient banner={campaigns.landing} campaign={campaigns.pricing} pricing={pricing} />;
}
