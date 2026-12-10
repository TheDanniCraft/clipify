/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";

const rejected = (error: string, account: unknown) => ({ status: 302, path: "/login", error, returnUrl: "/dashboard", signedIn: false, account });
const completed = (creator: string, email: string) => ({ status: 302, path: "/dashboard", error: null, returnUrl: null, signedIn: true, account: { email, verified: true, creator, creatorEmail: email } });
const unfinished = (email: string) => ({ email, verified: false, creator: null, creatorEmail: null });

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
			users: 5,
		});
	},
	65000,
);
