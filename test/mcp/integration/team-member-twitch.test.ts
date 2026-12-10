/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";

const login = (id: string, email: string, workspaces: string[]) => ({ name: `Twitch${id}`, twitch: [id], creators: [{ id, username: `Twitch${id}`, email, avatar: `https://example.invalid/${id}.png` }], workspaces });
const emailOnly = { name: "", twitch: [], creators: [], workspaces: ["creator:100"] };
const invitation = (invitationId: string, error: string | null = null) => ({ path: "/accept-invitation", query: { invitationId }, error });
const settings = (error: string | null) => ({ path: "/dashboard/settings/security", query: { twitch: error ? "failed" : "connected" }, error });
const team = { creator: "100", workspace: "creator:100" };

describe.each(["production", "preview"])("team members with Twitch through the %s callback", (deployment) => {
	let results: any;
	beforeAll(() => {
		results = runMcpProbe("team-member-twitch-probe", [deployment], 60000);
	}, 65000);

	test("a matching invitation is accepted and opens the team's workspace, also on the next sign-in", () => {
		expect(results.freshInvitation).toEqual({ callback: invitation("fresh"), beforeAccepting: { creator: "201", workspace: null }, accepted: 200, afterAccepting: team, login: login("201", "invited@example.invalid", ["creator:100", "creator:201"]), nextSignIn: team });
	});

	test("another email address signs nobody in and creates no login", () => {
		expect(results.differentEmail).toEqual({ newcomer: invitation("differs", "invitation_email_mismatch"), signedIn: null, login: null, existingCreator: invitation("differs-existing", "invitation_email_mismatch"), existingSignedIn: null });
	});

	test("an email-only login is never linked by a matching address", () => {
		expect(results.emailOnlyLogin).toEqual({ teamPage: { path: "/login/editor", query: { returnUrl: "/dashboard/clips" }, error: "account_not_linked" }, invitationPage: invitation("member-again", "account_not_linked"), signedIn: null, login: emailOnly });
	});

	test("refused, interrupted and expired connections leave both logins unchanged", () => {
		expect(results.refusedConnections).toEqual({ taken: settings("account_already_linked_to_different_user"), unverified: settings("email_not_verified"), interrupted: settings("twitch_setup_failed"), expired: settings("unable_to_link_account"), login: emailOnly, owner: login("100", "owner@example.invalid", ["creator:100"]) });
	});

	test("connecting keeps the Clipify email, uses the Twitch name and stays in the team", () => {
		expect(results.connected).toEqual({ callback: settings(null), stays: team, second: settings("twitch_already_connected"), login: login("203", "member@example.invalid", ["creator:100", "creator:203"]), nextSignIn: { path: "/dashboard", query: {}, error: null }, nextOpens: team, notices: ["member@example.invalid"] });
	});

	test("agency members open their agency unless it is no longer active", () => {
		expect(results.agency).toEqual({ agency: { creator: "205", workspace: "agency" }, homes: ["/dashboard/agency", "/dashboard/clips", "/dashboard", "/dashboard"], suspended: { creator: "205", workspace: null } });
	});

	test("the team member page leads to the team, a waiting invitation or a choice", () => {
		expect(results.teamPage).toEqual({ member: "/dashboard/clips", invited: "/accept-invitation?invitationId=waiting", choice: ["creator:100", "creator:206"], uninvited: "/dashboard" });
	});

	test("a creator who joins a team later keeps opening their own channel", () => {
		expect(results.establishedCreator).toEqual({ creator: "206", workspace: null });
	});
});
