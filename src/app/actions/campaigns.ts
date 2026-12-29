"use server";

import { validateAuth } from "@actions/auth";
import { usesCreemCheckout } from "@/server/billing-migration/settings";
import { getActiveCampaigns } from "@/server/campaigns";
import { NO_CAMPAIGNS, type ActiveCampaigns } from "@lib/campaigns";

export async function getActiveCampaignsAction(): Promise<ActiveCampaigns> {
	const campaigns = await getActiveCampaigns();
	if (!campaigns.pricing?.discount) return campaigns;
	const user = await validateAuth();
	if (!user) return NO_CAMPAIGNS;
	// The discount is read from Creem, so it is no promise for people who still pay through Stripe.
	return (await usesCreemCheckout(user.id)) ? campaigns : { ...campaigns, pricing: { ...campaigns.pricing, discount: null } };
}
