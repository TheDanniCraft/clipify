/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";

type Contact = { email: string; confirmed: boolean };
const account = (email: string, verified: boolean, creator: string | null, contact?: Contact) => ({ email, verified, creator, contact: contact?.email ?? null, unconfirmed: contact ? !contact.confirmed : null });
const rejected = (error: string, saved: unknown) => ({ status: 302, path: "/login", error, returnUrl: "/dashboard", signedIn: false, account: saved });
const signedIn = (saved: unknown) => ({ status: 302, path: "/dashboard", error: null, returnUrl: null, signedIn: true, account: saved });
/** The address signs this login in and receives its emails. */
const confirmed = (creator: string, email: string) => signedIn(account(email, true, creator, { email, confirmed: true }));
/** Only Twitch signs this login in; the address is contact information. */
const twitchOnly = (creator: string, email: string, proven = false) => account(`twitch-${creator}@unconfirmed.invalid`, false, creator, { email, confirmed: proven });
const codeSignIn = (email: string, accounts: string[] = []) => ({ status: 200, email, verified: true, accounts });

describe.each(["production", "preview"])("Twitch sign-in through the %s callback", (deployment) => {
	let results: any;
	beforeAll(() => {
		results = runMcpProbe("twitch-email-verification-probe", [deployment], 60000);
	}, 65000);

	test("an unverified email signs up and in, and becomes the sign-in email once verified", () => {
		expect(results.firstUnverified).toEqual(signedIn(twitchOnly("101", "fresh@example.invalid")));
		expect(results.repeatUnverified).toEqual(results.firstUnverified);
		expect(results.afterVerifying).toEqual(confirmed("101", "fresh@example.invalid"));
		expect(results.establishedUnverified).toEqual(confirmed("101", "fresh@example.invalid"));
		expect(results.missingEmail).toEqual(rejected("email_not_found", null));
	});

	test("unproven addresses get no welcome email and the stand-in address gets none at all", () => {
		expect(results.welcomedUnverified).toEqual([]);
		expect(results.placeholderMail).toEqual([]);
	});

	test("logins that an earlier release left unfinished complete on the next sign-in", () => {
		expect(results.leftoverUnverified).toEqual(signedIn(twitchOnly("102", "leftover@example.invalid")));
		expect(results.leftoverVerified).toEqual(confirmed("102", "leftover@example.invalid"));
		expect(results.leftoverOtherEmail).toEqual(confirmed("103", "after@example.invalid"));
	});

	test("a Twitch account never gets into or past a login that signs in by email", () => {
		expect(results.leftoverTakenEmail).toEqual(rejected("account_not_linked", account("blocked@example.invalid", false, null)));
		expect(results.emailOwnedByOtherUser).toEqual(rejected("account_not_linked", null));
		expect(results.unverifiedOwnedByOtherUser).toEqual(rejected("account_not_linked", null));
	});

	test("an unproven address stays free for its owner", () => {
		expect(results.ownerAfterClaim).toEqual(confirmed("107", "claimed@example.invalid"));
		expect(results.claimAfterOwner).toEqual(signedIn(twitchOnly("106", "claimed@example.invalid")));
		expect(results.ownerOverLeftover).toEqual(confirmed("121", "squatted@example.invalid"));
		expect(results.leftoverAfterOwner).toEqual(signedIn(twitchOnly("120", "squatted@example.invalid")));
	});

	test("an email code opens a separate login and stops the unproven Twitch account until it is verified", () => {
		expect(results.codeAfterClaim).toEqual(codeSignIn("coded@example.invalid"));
		expect(results.refusedAfterCode).toEqual(rejected("account_not_linked", twitchOnly("108", "coded@example.invalid")));
		expect(results.verifiedAfterCode).toEqual(signedIn(twitchOnly("108", "coded@example.invalid", true)));
		expect(results.codeOverLeftover).toEqual(codeSignIn("unproven@example.invalid"));
		expect(results.leftoverAfterCode).toEqual(rejected("account_not_linked", null));
	});

	test("confirming an address in settings never opens or joins another login", () => {
		expect(results.confirmFree).toEqual({ signIn: true });
		expect(results.confirmedFree).toEqual(account("proven@example.invalid", true, "130", { email: "proven@example.invalid", confirmed: true }));
		expect(results.codeAfterConfirm).toEqual(codeSignIn("proven@example.invalid", ["130"]));
		expect(results.twitchAfterConfirm).toEqual(confirmed("130", "proven@example.invalid"));
		expect(results.confirmOwned).toEqual({ signIn: false });
		expect(results.confirmedOwned).toEqual(twitchOnly("131", "mailer@example.invalid", true));
		expect(results.confirmOverLeftover).toEqual({ signIn: true });
		expect(results.leftoverReleased).toEqual({ email: "twitch-133@unconfirmed.invalid", verified: false });
	});

	test("an unconfirmed address only gets notices about Pro access and a paused account, without private details", () => {
		expect(results.deliverUnconfirmed).toEqual({ access: true, payload: { userId: expect.any(String), name: "", reason: "" }, membership: false, badge: false, placeholder: false });
		expect(results.deliverAfterOwner).toBe(false);
		expect(results.deliverConfirmed).toBe(true);
	});

	test("three channels on one verified address all work, and the code opens the first", () => {
		expect(results.channels).toEqual([confirmed("110", "channels@example.invalid"), signedIn(twitchOnly("111", "channels@example.invalid", true)), signedIn(twitchOnly("112", "channels@example.invalid", true))]);
		expect(results.codeForChannels).toEqual(codeSignIn("channels@example.invalid", ["110"]));
	});

	test("a Runner grant that Twitch refuses no longer blocks signing in", () => {
		expect(results.runnerRenewed).toEqual({ signedIn: true, error: null, runner: true, kept: false, disabled: false });
		expect(results.runnerOutage).toEqual({ signedIn: false, error: "FAILED_TO_GET_ACCESS_TOKEN", runner: true, kept: true, disabled: false });
		expect(results.runnerRefused).toEqual({ signedIn: true, error: null, runner: false, kept: false, disabled: false });
	});

	test("a Runner grant that Twitch ended before it expired no longer blocks signing in", () => {
		expect(results.revokedRenewed).toEqual({ signedIn: true, error: null, runner: true, kept: false, disabled: false });
		expect(results.revokedRefused).toEqual({ signedIn: true, error: null, runner: false, kept: false, disabled: false });
	});
});
