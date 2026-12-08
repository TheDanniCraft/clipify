/**
 * Clipify's affiliate program runs on Creem. Creem tracks referral links, attributes sales on its hosted
 * checkout and pays affiliates out, so Clipify only explains the program and links to it.
 * Keep these values in line with the program settings in Creem's Affiliate Hub.
 */
export const referralProgram = {
	commissionPercent: 20,
	cookieDays: 30,
	/** Creem's affiliate portal. Replace it with the program's public join link once the program is public. */
	joinUrl: "https://affiliates.creem.io",
	payoutMinimum: "€50",
} as const;
