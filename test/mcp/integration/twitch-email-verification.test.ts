/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";

const rejected = (error: string, account: unknown) => ({ status: 302, path: "/login", error, returnUrl: "/dashboard", signedIn: false, account });
const completed = (creator: string, email: string) => ({ status: 302, path: "/dashboard", error: null, returnUrl: null, signedIn: true, account: { email, verified: true, creator, creatorEmail: email } });
const unfinished = (email: string) => ({ email, verified: false, creator: null, creatorEmail: null });
const codeSignIn = (email: string) => ({ status: 200, email, verified: true, accounts: [] });

test.each(["production", "preview"])(
	"%s Twitch callbacks require a verified email and finish creator setup once it is verified",
	(deployment) => {
		expect(runMcpProbe("twitch-email-verification-probe", [deployment], 60000)).toEqual({
			firstUnverified: rejected("email_not_verified", null),
			repeatUnverified: rejected("email_not_verified", null),
			afterVerifying: completed("101", "fresh@example.invalid"),
			establishedUnverified: completed("101", "fresh@example.invalid"),
			leftoverUnverified: rejected("email_not_verified", unfinished("leftover@example.invalid")),
			leftoverVerified: completed("102", "leftover@example.invalid"),
			leftoverOtherEmail: completed("103", "after@example.invalid"),
			leftoverTakenEmail: rejected("account_not_linked", unfinished("blocked@example.invalid")),
			emailOwnedByOtherUser: rejected("account_not_linked", null),
			ownerAfterRefusal: completed("107", "claimed@example.invalid"),
			codeAfterRefusal: codeSignIn("coded@example.invalid"),
			refusedAfterCode: rejected("account_not_linked", null),
			codeOverLeftover: codeSignIn("unproven@example.invalid"),
			leftoverAfterCode: rejected("account_not_linked", null),
			users: 8,
		});
	},
	65000,
);
