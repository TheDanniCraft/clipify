import { Faq } from "@types";
import { referralProgram } from "@lib/referralProgram";

const { commissionPercent, cookieDays, payoutMinimum } = referralProgram;

const faqs: Faq[] = [
	{
		title: "How does the Clipify referral program work?",
		content: `After joining, you get your personal referral link. When someone subscribes to Clipify Pro through your link, you earn ${commissionPercent}% of their payments.`,
	},
	{
		title: "How does tracking work?",
		content: `Your link sets a ${cookieDays} day cookie. If someone visits Clipify through your link and subscribes within ${cookieDays} days, the sale is credited to you.`,
	},
	{
		title: "What counts as a valid referral?",
		content: `A new customer who clicks your link and subscribes to Clipify Pro within ${cookieDays} days. Self-referrals and referrals through multiple accounts don't count.`,
	},
	{
		title: "Who runs the program?",
		content: "The program runs on Creem, Clipify's payment provider. You sign in to the Creem affiliate portal to get your link, see your stats and request payouts.",
	},
	{
		title: "When are commissions available?",
		content: "New commissions are held for 7 to 12 days, in case of refunds. After that they count toward your next payout.",
	},
	{
		title: "How do payouts work?",
		content: `Payouts go out on the 1st and 15th of each month once your balance reaches ${payoutMinimum}. Creem asks you to verify your identity and add a bank account or crypto wallet before your first payout.`,
	},
	{
		title: "Why didn't I receive a commission?",
		content: "Usually tracking couldn't be completed: cookie blockers, deleted cookies, switching devices, or a different link. Refunded payments don't earn a commission either.",
	},
	{
		title: "What promotional methods are not allowed?",
		content: "Spam, misleading claims, fake traffic and promoting Clipify alongside illegal or harmful content. Honest recommendations to your audience are always welcome.",
	},
];

export default faqs;
