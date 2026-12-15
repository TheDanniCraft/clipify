/**
 * Clipify's affiliate program runs on Creem. Creem tracks referral links, attributes sales on its hosted
 * checkout and pays affiliates out, so Clipify only explains the program and links to it.
 * Keep these values in line with the program settings in Creem's Affiliate Hub.
 */
export const referralProgram = {
	commissionPercent: 20,
	cookieDays: 30,
	/** The program's public join page in Creem's Affiliate Hub. */
	joinUrl: "https://affiliates.creem.io/join/clipify",
	payoutMinimum: "€50",
	/** Where affiliates with a big reach and event partners get in touch. */
	contactUrl: "https://help.clipify.us/hc/clipify/articles/1756597294-collaborations",
} as const;
