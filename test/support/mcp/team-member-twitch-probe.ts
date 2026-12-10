import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { createMcpPostgresFixture } from "./postgres";

type TwitchIdentity = { subject: string; email: string; verified?: boolean };

/** Drives team member sign-in, invitations and Connect Twitch through the installed routes, directly or through the OAuth proxy. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	const preview = process.argv[2] === "preview";
	const origin = preview ? "https://beta-519.clipify.cloud.thedannicraft.de" : "https://clipify.us";
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: origin, BETTER_AUTH_SECRET: "isolated-sign-in-auth-secret-32-characters", OAUTH_PROXY_SECRET: "isolated-sign-in-proxy-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", USESEND_API_KEY: "" });
	delete process.env.COOLIFY_URL;
	let identity: TwitchIdentity;
	let twitchAvailable = true;
	globalThis.fetch = (async (value: RequestInfo | URL) => {
		assert.equal(String(value), "https://api.twitch.tv/helix/users");
		return twitchAvailable ? Response.json({ data: [{ id: identity.subject, created_at: "2012-04-15T13:45:00.000Z", display_name: `Twitch${identity.subject}`, profile_image_url: `https://example.invalid/${identity.subject}.png` }] }) : new Response(null, { status: 503 });
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { getAuthActorContext } = await import("@/auth/session");
	const { dbPool } = await import("@/db/client");
	const rows = async (query: string, values: unknown[] = []) => (await fixture.pool.query(query, values)).rows;
	try {
		const remote = preview ? betterAuth({ ...auth.options, baseURL: "https://clipify.us", plugins: [oAuthProxy({ currentURL: "https://clipify.us", productionURL: "https://clipify.us", secret: process.env.OAUTH_PROXY_SECRET, maxAge: 60 })] }) : auth;
		for (const instance of new Set([auth, remote])) {
			const provider = (await instance.$context).socialProviders.find((item) => typeof item !== "function" && item.id === "twitch");
			assert(provider && typeof provider !== "function");
			provider.validateAuthorizationCode = async () => ({ accessToken: "fixture-access", refreshToken: "fixture-refresh", accessTokenExpiresAt: new Date(Date.now() + 3600000), scopes: ["openid", "user:read:email"] });
			provider.getUserInfo = async () => {
				const verified = identity.verified !== false;
				const name = `Twitch${identity.subject}`;
				return { user: { name, email: identity.email, emailVerified: verified }, data: { sub: identity.subject, preferred_username: name, email: identity.email, email_verified: verified } };
			};
		}
		const cookiesOf = (response: Response) =>
			response.headers
				.getSetCookie()
				.map((value) => value.split(";")[0])
				.join("; ");
		const post = (path: string, body: unknown, cookie = "") => auth.handler(new Request(`${origin}/api/auth${path}`, { method: "POST", headers: { origin, cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
		async function twitch(path: string, next: TwitchIdentity, body: Record<string, unknown>, cookie = "", interrupt?: () => Promise<unknown>) {
			identity = next;
			await rows('DELETE FROM auth."rate_limit"');
			const started = await post(path, { provider: "twitch", ...body }, cookie);
			assert.equal(started.status, 200);
			const browser = [cookie, cookiesOf(started)].filter(Boolean).join("; ");
			const state = new URL((await started.json()).url).searchParams.get("state")!;
			await interrupt?.();
			let response = await remote.handler(new Request(`https://clipify.us/api/auth/callback/twitch?code=fixture-code&state=${encodeURIComponent(state)}`, { headers: preview ? {} : { cookie: browser } }));
			if (preview) {
				const completion = response.headers.get("location")!;
				assert(completion.startsWith(`${origin}/api/auth/callback/twitch/oauth-proxy?`));
				response = await auth.handler(new Request(completion, { headers: { cookie: browser } }));
			}
			const target = new URL(response.headers.get("location")!, origin);
			return { path: `${target.pathname}`, query: Object.fromEntries([...target.searchParams].filter(([key]) => key !== "error" && key !== "error_description")), error: target.searchParams.get("error"), cookie: cookiesOf(response) };
		}
		const signIn = (next: TwitchIdentity, body: Record<string, unknown> = { callbackURL: "/dashboard", errorCallbackURL: "/login/editor?returnUrl=%2Fdashboard%2Fclips" }) => twitch("/sign-in/social", next, body);
		const connect = (next: TwitchIdentity, cookie: string, interrupt?: () => Promise<unknown>) => twitch("/link-social", next, { callbackURL: "/dashboard/settings/security?twitch=connected", errorCallbackURL: "/dashboard/settings/security?twitch=failed" }, cookie, interrupt);
		async function signInWithCode(email: string, name?: string) {
			await rows('DELETE FROM auth."rate_limit"');
			const otp = await auth.api.createVerificationOTP({ body: { email, type: "sign-in" } });
			const response = await post("/sign-in/email-otp", { email, otp, ...(name ? { name } : {}) });
			assert.equal(response.status, 200);
			return cookiesOf(response);
		}
		const userOf = async (cookie: string) => (await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? null;
		/** The creator dashboard and workspace this browser opens. */
		async function opens(cookie: string) {
			const headers = new Headers({ cookie });
			const actor = await getAuthActorContext(headers);
			const session = await auth.api.getSession({ headers });
			return { creator: actor?.creatorId ?? null, workspace: (session?.session as { activeOrganizationId?: string | null } | undefined)?.activeOrganizationId ?? null };
		}
		/** Everything a login holds, so an unchanged login can be compared as a whole. */
		async function login(email: string) {
			const [user] = await rows('SELECT id,name,email FROM auth."user" WHERE email=$1', [email]);
			if (!user) return null;
			const creators = await rows("SELECT u.id,u.username,u.email,u.avatar FROM users u JOIN creator_identity_links l ON l.creator_id=u.id WHERE l.auth_user_id=$1", [user.id]);
			return { name: user.name, twitch: (await rows("SELECT account_id FROM auth.account WHERE user_id=$1 AND provider_id='twitch' ORDER BY account_id", [user.id])).map((row) => row.account_id), creators, workspaces: (await rows("SELECT organization_id FROM auth.member WHERE user_id=$1 ORDER BY organization_id", [user.id])).map((row) => row.organization_id) };
		}
		async function invite(id: string, email: string, organizationId = "creator:100") {
			const [owner] = await rows("SELECT user_id FROM auth.member WHERE organization_id='creator:100' AND role='owner'");
			await rows("INSERT INTO auth.invitation(id,organization_id,email,role,status,expires_at,created_at,inviter_id) VALUES($1,$2,$3,'operations','pending',now()+interval '7 days',now(),$4)", [id, organizationId, email, owner.user_id]);
			const url = `/accept-invitation?invitationId=${id}`;
			return { callbackURL: url, errorCallbackURL: url, additionalData: { invitationId: id } };
		}
		const accept = async (invitationId: string, cookie: string) => (await post("/organization/accept-invitation", { invitationId }, cookie)).status;
		const outcome = ({ path, query, error }: Awaited<ReturnType<typeof twitch>>) => ({ path, query, error });
		const results: Record<string, unknown> = {};

		await signIn({ subject: "100", email: "owner@example.invalid" });

		// No Clipify login yet: the invitation is accepted with Twitch and the team's workspace opens, now and next time.
		const invited = await signIn({ subject: "201", email: "Invited@example.invalid" }, await invite("fresh", "invited@example.invalid"));
		const beforeAccepting = await opens(invited.cookie);
		const accepted = await accept("fresh", invited.cookie);
		results.freshInvitation = { callback: outcome(invited), beforeAccepting, accepted, afterAccepting: await opens(invited.cookie), login: await login("invited@example.invalid"), nextSignIn: await opens((await signIn({ subject: "201", email: "invited@example.invalid" })).cookie) };

		// The Twitch address is not the invited one: nobody is signed in or signed up.
		const other = await signIn({ subject: "202", email: "someone@example.invalid" }, await invite("differs", "expected@example.invalid"));
		const existing = await signIn({ subject: "100", email: "owner@example.invalid" }, await invite("differs-existing", "expected@example.invalid"));
		results.differentEmail = { newcomer: outcome(other), signedIn: await userOf(other.cookie), login: await login("someone@example.invalid"), existingCreator: outcome(existing), existingSignedIn: await userOf(existing.cookie) };

		// An email-only login exists for the address: nothing is linked and the return path survives.
		const member = await signInWithCode("member@example.invalid");
		await invite("member", "member@example.invalid");
		assert.equal(await accept("member", member), 200);
		const refused = await signIn({ subject: "203", email: "member@example.invalid" });
		const refusedInvitation = await signIn({ subject: "203", email: "member@example.invalid" }, await invite("member-again", "member@example.invalid"));
		results.emailOnlyLogin = { teamPage: outcome(refused), invitationPage: outcome(refusedInvitation), signedIn: await userOf(refused.cookie), login: await login("member@example.invalid") };

		// Connecting is refused without changes when Twitch cannot vouch for the person or the account is taken.
		const taken = await connect({ subject: "100", email: "owner@example.invalid" }, member);
		const unverified = await connect({ subject: "203", email: "member@example.invalid", verified: false }, member);
		twitchAvailable = false;
		const interrupted = await connect({ subject: "203", email: "member@example.invalid" }, member);
		twitchAvailable = true;
		const signedOut = await signInWithCode("member@example.invalid");
		const expired = await connect({ subject: "203", email: "member@example.invalid" }, signedOut, () => post("/sign-out", {}, signedOut));
		results.refusedConnections = { taken: outcome(taken), unverified: outcome(unverified), interrupted: outcome(interrupted), expired: outcome(expired), login: await login("member@example.invalid"), owner: await login("owner@example.invalid") };

		// Connecting from the signed-in login works with any Twitch address, keeps the Clipify email and stays in the team.
		const connected = await connect({ subject: "203", email: "streaming@example.invalid" }, member);
		const second = await connect({ subject: "204", email: "second@example.invalid" }, member);
		const later = await signIn({ subject: "203", email: "streaming@example.invalid" });
		results.connected = { callback: outcome(connected), stays: await opens(member), second: outcome(second), login: await login("member@example.invalid"), nextSignIn: outcome(later), nextOpens: await opens(later.cookie), notices: (await rows("SELECT recipient FROM notification_outbox WHERE payload->>'change'='twitch-connected'")).map((row) => row.recipient) };

		// Agency members land in the agency, and an ended membership falls back to their own workspace.
		await rows("INSERT INTO auth.organization(id,name,slug,created_at,metadata) VALUES('agency','Agency','agency',now(),'{\"accountType\":\"agency\"}')");
		await rows("INSERT INTO agency_accounts(organization_id,status,commercial_reference,creator_seat_limit,provisioned_by) SELECT 'agency','active','fixture',1,user_id FROM auth.member WHERE organization_id='creator:100' AND role='owner'");
		const staff = await signInWithCode("staff@example.invalid");
		await invite("staff", "staff@example.invalid", "agency");
		assert.equal(await accept("staff", staff), 200);
		await connect({ subject: "205", email: "staff@example.invalid" }, staff);
		const agency = await opens((await signIn({ subject: "205", email: "staff@example.invalid" })).cookie);
		const { workspaceHome } = await import("@/auth/workspace-landing");
		const homes = [await workspaceHome("agency", "/dashboard"), await workspaceHome("agency", "/dashboard/clips"), await workspaceHome("creator:100", ""), await workspaceHome(null, "/dashboard")];
		await rows("UPDATE agency_accounts SET status='suspended'");
		const suspended = await opens((await signIn({ subject: "205", email: "staff@example.invalid" })).cookie);
		results.agency = { agency, homes, suspended };

		// A creator who joins a team later keeps opening their own channel.
		const creator = await signIn({ subject: "206", email: "creator@example.invalid" });
		await rows("UPDATE auth.member SET created_at=now()-interval '30 days' WHERE organization_id='creator:206'");
		await invite("creator", "creator@example.invalid");
		assert.equal(await accept("creator", creator.cookie), 200);
		results.establishedCreator = await opens((await signIn({ subject: "206", email: "creator@example.invalid" })).cookie);

		// After Twitch on the team member page: the open team, a waiting invitation, or a choice between workspaces.
		const { resolveTeamSignIn } = await import("@/auth/team-sign-in");
		const teamPage = async (cookie: string, returnUrl = "/dashboard") => {
			const landing = await resolveTeamSignIn((await auth.api.getSession({ headers: new Headers({ cookie }) }))!, returnUrl);
			return "redirectTo" in landing ? landing.redirectTo : landing.workspaces.map(({ id }) => id).sort();
		};
		await invite("waiting", "waiting@example.invalid");
		const waiting = await signIn({ subject: "207", email: "waiting@example.invalid" });
		const uninvited = await signIn({ subject: "208", email: "uninvited@example.invalid" });
		results.teamPage = { member: await teamPage(later.cookie, "/dashboard/clips"), invited: await teamPage(waiting.cookie), choice: await teamPage((await signIn({ subject: "206", email: "creator@example.invalid" })).cookie), uninvited: await teamPage(uninvited.cookie) };

		process.stdout.write(JSON.stringify(results) + "\n");
	} finally {
		await dbPool.end();
		await fixture.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
