/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";

const before = { login: { email: "old@example.invalid", verified: true }, profile: "old@example.invalid", accounts: ["100"], notices: [] };

describe.each(["production", "preview"])("refreshing the email from Twitch through the %s callback", (deployment) => {
	let results: any;
	beforeAll(() => {
		results = runMcpProbe("twitch-email-refresh-probe", [deployment], 60000);
	}, 65000);

	test("every refusal leaves the login, profile and accounts unchanged", () => {
		expect(results.refused).toEqual({ unconfirmed: "email_refresh_expired", outdated: "email_refresh_expired", expired: "email_refresh_expired", unverified: "email_not_verified", otherLogin: "twitch_account_mismatch", unknownTwitch: "twitch_account_mismatch", inUse: "email_in_use", unchanged: "email_unchanged", saved: before });
	});

	test("signing in never refreshes the email", () => {
		expect(results.signIn).toEqual(before);
	});

	test("a confirmed refresh updates login and profile once and notifies both addresses", () => {
		expect(results.updated).toEqual({ outcome: "updated", saved: { login: { email: "new@example.invalid", verified: true }, profile: "new@example.invalid", accounts: ["100"], notices: ["new@example.invalid", "old@example.invalid"] }, runnerTokenKept: true, again: "email_refresh_expired" });
	});
});
