import { EmailNotice, renderBrandedEmail } from "./layout";
import { emailUrl, formatEmailDate } from "./formatting";
import { createElement } from "react";

export type BillingMigrationEmail = {
	type: "billing-migration";
	event: "announcement" | "reminder" | "checkout-abandoned" | "first-charge" | "first-charge-failed" | "cutoff-cancelled";
	name: string;
	cutoffAt?: string | null;
	daysLeft?: number;
	bonusDays?: number;
	firstChargeAt?: string | null;
	price?: string | null;
	accessEndsAt?: string | null;
};

const MIGRATION_PATH = "/dashboard/settings/migration";
const BILLING_PATH = "/dashboard/settings?tab=billing";
const signOff = "Daniel / TheDanniCraft, founder of Clipify.us";

function dayWord(days: number) {
	return `${days} ${days === 1 ? "day" : "days"}`;
}

export async function renderBillingMigrationEmail(input: BillingMigrationEmail) {
	const hi = `Hi ${input.name},`;
	const cutoff = input.cutoffAt ? formatEmailDate(new Date(input.cutoffAt)) : null;
	const bonus = input.bonusDays ? ` As a thank you, you get ${dayWord(input.bonusDays)} of Pro for free on top of the time you already paid for, and you keep your current price for as long as you stay subscribed.` : " You keep the time you already paid for.";
	switch (input.event) {
		case "announcement":
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: "Clipify Pro is moving to a new payment provider",
				paragraphs: [
					hi,
					"I'm moving Clipify's payments from Stripe to Creem. Your card can't be moved over for you, so I need your help with one short step: enter your payment details once on the new checkout.",
					`It takes about a minute.${bonus}`,
					cutoff ? `Please do this before ${cutoff}. After that date your current subscription won't renew.` : "Your current subscription keeps running until you switch.",
					"Thank you for sticking with Clipify. If anything is unclear, just reply to this email.",
					signOff,
				],
				children: createElement(EmailNotice, { type: "info", title: "Nothing is charged today" }, "Your first charge on Creem happens only when the time you already paid for runs out."),
				action: { label: "Move my subscription", url: emailUrl(MIGRATION_PATH) },
			});
		case "reminder": {
			const days = input.daysLeft ?? 0;
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: days <= 1 ? "Last day to move your Clipify Pro subscription" : `${dayWord(days)} left to move your Clipify Pro subscription`,
				paragraphs: [hi, `A quick reminder: your Clipify Pro subscription still needs to move to the new payment provider.${cutoff ? ` The deadline is ${cutoff}.` : ""}`, `It takes about a minute.${bonus}`, "If you don't move it, your current subscription won't renew and Pro ends when your paid time runs out.", signOff],
				children: createElement(EmailNotice, { type: days <= 3 ? "warning" : "info", title: days <= 1 ? "Ends tomorrow" : `${dayWord(days)} left` }, "Your saved setup and content stay either way."),
				action: { label: "Move my subscription", url: emailUrl(MIGRATION_PATH) },
			});
		}
		case "checkout-abandoned":
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: "Your Clipify Pro move isn't finished yet",
				paragraphs: [hi, "You started moving your Clipify Pro subscription to the new payment provider, but the checkout wasn't completed.", "You can pick it up again from your settings. Your offer is still the same.", signOff],
				action: { label: "Finish moving", url: emailUrl(MIGRATION_PATH) },
			});
		case "first-charge": {
			const when = input.firstChargeAt ? formatEmailDate(new Date(input.firstChargeAt)) : "soon";
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: input.daysLeft === 1 ? "Your first Clipify Pro charge on Creem is tomorrow" : "Your first Clipify Pro charge on Creem is coming up",
				paragraphs: [hi, `Your Clipify Pro subscription on Creem will be charged for the first time on ${when}${input.price ? ` (${input.price})` : ""}.`, "If you want to check or change your card first, you can do that in your billing settings.", signOff],
				action: { label: "Manage billing", url: emailUrl(BILLING_PATH) },
			});
		}
		case "first-charge-failed":
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: "Your Clipify Pro payment didn't go through",
				paragraphs: [hi, "The first charge for your Clipify Pro subscription on Creem didn't go through.", "Please update your card in your billing settings so you keep Pro. If the payment can't be collected, the subscription is cancelled and restarting it uses the current price.", signOff],
				children: createElement(EmailNotice, { type: "warning", title: "Action needed" }, "Update your payment method to keep your Pro features."),
				action: { label: "Update payment method", url: emailUrl(BILLING_PATH) },
			});
		case "cutoff-cancelled": {
			const ends = input.accessEndsAt ? formatEmailDate(new Date(input.accessEndsAt)) : null;
			return renderBrandedEmail({
				emailType: "billing-migration",
				subject: "Your old Clipify Pro subscription won't renew",
				paragraphs: [hi, `Payments for Clipify have moved to Creem, and your old subscription wasn't moved before the deadline, so it won't renew.${ends ? ` You keep Pro until ${ends}.` : ""}`, "You can subscribe again on the new checkout any time. Your saved setup and content are still here.", signOff],
				action: { label: "Subscribe again", url: emailUrl(MIGRATION_PATH) },
			});
		}
	}
}
