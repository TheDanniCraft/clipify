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
		expect(results.refusedConnections).toEqual({ taken: settings("account_already_linked_to_different_user"), interrupted: settings("twitch_setup_failed"), expired: settings("unable_to_link_account"), login: emailOnly, owner: login("100", "owner@example.invalid", ["creator:100"]) });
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

	test("an unverified email never accepts an invitation, and an invitation blocks nobody", () => {
		expect(results.unverifiedInvitation).toEqual({ stillWorks: { path: "/dashboard", query: {}, error: null }, invitation: invitation("joiner", "email_not_verified"), signedIn: null, unprovenAccept: 403, provenAccept: 200, blocked: { path: "/login/editor", query: { returnUrl: "/dashboard/clips" }, error: "account_not_linked" }, separate: { creator: "100", login: emailOnly } });
	});

	test("connecting the Twitch account joins both logins and ends the old one", () => {
		expect(results.joined).toEqual({
			stale: settings("reauthentication_required"),
			unchanged: { ...emailOnly, workspaces: ["creator:100", "creator:301"] },
			callback: settings(null),
			oldSession: null,
			oldLogin: 0,
			oldPasskeys: 0,
			mutedDiscord: ["joiner@example.invalid"],
			login: login("301", "joiner@example.invalid", ["creator:100", "creator:301"]),
			roles: ["creator:100 operations", "creator:301 owner"],
			contact: [{ email: "joiner@example.invalid", unconfirmed: false }],
			runnerTokenKept: true,
			nextSignIn: { path: "/dashboard", query: {}, error: null },
			again: settings(null),
			audit: 1,
		});
	});

	test("a join happens once and never touches a login with its own email or channel", () => {
		expect(results.joinLimits).toEqual({ race: ["already-joined", "joined"], creators: 1, second: settings("account_already_linked_to_different_user"), separate: settings("account_already_linked_to_different_user"), owner: ["304"], stranger: { ...emailOnly, workspaces: [] } });
		expect(results.firstConnection).toEqual({ callback: settings(null), login: login("305", "stranger@example.invalid", ["creator:305"]) });
	});

	// A new reference to a login must also move in joinTwitchLogin, otherwise joining loses or blocks it.
	test("every reference to a login is known to the join", () => {
		expect(results.references).toEqual([
			"auth.account.user_id",
			"auth.invitation.inviter_id",
			"auth.member.user_id",
			"auth.oauth_access_token.user_id",
			"auth.oauth_client.user_id",
			"auth.oauth_consent.user_id",
			"auth.oauth_refresh_token.user_id",
			"auth.passkey.user_id",
			"auth.session.user_id",
			"public.account_deletion_requests.recovered_by",
			"public.account_deletion_requests.requested_by",
			"public.agency_accounts.provisioned_by",
			"public.agency_creator_links.accepted_by",
			"public.agency_creator_links.proposed_by",
			"public.agency_creator_links.revoked_by",
			"public.audit_events.actor_user_id",
			"public.connected_app_grants.provisioned_by",
			"public.creator_identity_links.auth_user_id",
			"public.discord_muted_people.auth_user_id",
			"public.mcp_connection_grants.auth_user_id",
			"public.mcp_mutation_retries.auth_user_id",
		]);
	});

	test("a creator who joins a team later keeps opening their own channel", () => {
		expect(results.establishedCreator).toEqual({ creator: "206", workspace: null });
	});
});
