import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { createMcpPostgresFixture } from "./postgres";
import { twitchUserInfo } from "./twitch-profile";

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
			provider.getUserInfo = async () => twitchUserInfo(provider, { ...identity, name: `Twitch${identity.subject}` });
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
		twitchAvailable = false;
		const interrupted = await connect({ subject: "203", email: "member@example.invalid" }, member);
		twitchAvailable = true;
		const signedOut = await signInWithCode("member@example.invalid");
		const expired = await connect({ subject: "203", email: "member@example.invalid" }, signedOut, () => post("/sign-out", {}, signedOut));
		results.refusedConnections = { taken: outcome(taken), interrupted: outcome(interrupted), expired: outcome(expired), login: await login("member@example.invalid"), owner: await login("owner@example.invalid") };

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

		// Someone starts with an unverified Twitch account, is invited, proves the address and connects Twitch.
		const streamer = { subject: "301", email: "joiner@example.invalid", verified: false };
		const before = await signIn(streamer);
		const beforeUser = await userOf(before.cookie);
		const joinInvitation = await invite("joiner", "joiner@example.invalid");
		const stillWorks = await signIn(streamer);
		const unprovenInvitation = await signIn(streamer, joinInvitation);
		const unprovenAccept = await accept("joiner", before.cookie);
		const joiner = await signInWithCode("joiner@example.invalid");
		const provenAccept = await accept("joiner", joiner);
		const blocked = await signIn(streamer);
		// The address alone opens nothing that belongs to the Twitch login.
		const separate = { creator: (await opens(joiner)).creator, login: await login("joiner@example.invalid") };
		results.unverifiedInvitation = { stillWorks: outcome(stillWorks), invitation: outcome(unprovenInvitation), signedIn: await userOf(unprovenInvitation.cookie), unprovenAccept, provenAccept, blocked: outcome(blocked), separate };

		await rows("UPDATE auth.account SET scope='channel:read:stream_key,channel:manage:broadcast', access_token='runner-token' WHERE user_id=$1", [beforeUser]);
		await rows("INSERT INTO auth.passkey(id,public_key,user_id,credential_id,counter,device_type,backed_up) VALUES('old-passkey','key',$1,'old-credential',0,'singleDevice',false)", [beforeUser]);
		await rows("INSERT INTO discord_muted_people(auth_user_id) VALUES($1)", [beforeUser]);
		await rows("INSERT INTO auth.member(id,organization_id,user_id,role,created_at) VALUES('joiner-own','creator:301',$1,'operations',now())", [await userOf(joiner)]);
		await rows("UPDATE auth.session SET created_at=now()-interval '6 minutes' WHERE user_id=$1", [await userOf(joiner)]);
		const staleJoin = await connect(streamer, joiner);
		const unchanged = await login("joiner@example.invalid");
		const recent = await signInWithCode("joiner@example.invalid");
		const joined = await connect(streamer, recent);
		const [tokens] = await rows("SELECT access_token FROM auth.account WHERE account_id='301'");
		results.joined = {
			stale: outcome(staleJoin),
			unchanged,
			callback: outcome(joined),
			oldSession: await userOf(before.cookie),
			oldLogin: (await rows('SELECT id FROM auth."user" WHERE id=$1', [beforeUser])).length,
			oldPasskeys: (await rows("SELECT id FROM auth.passkey WHERE id='old-passkey'")).length,
			mutedDiscord: (await rows("SELECT u.email FROM discord_muted_people m JOIN auth.user u ON u.id=m.auth_user_id")).map((row) => row.email),
			login: await login("joiner@example.invalid"),
			roles: (await rows("SELECT organization_id,role FROM auth.member WHERE user_id=$1 ORDER BY organization_id", [await userOf(recent)])).map((row) => `${row.organization_id} ${row.role}`),
			contact: await rows("SELECT email,email_unconfirmed AS unconfirmed FROM users WHERE id='301'"),
			runnerTokenKept: tokens.access_token === "runner-token",
			nextSignIn: outcome(await signIn(streamer)),
			again: outcome(await connect(streamer, recent)),
			audit: (await rows("SELECT count(*)::int AS count FROM audit_events WHERE action='account.logins.join' AND target_id='301'"))[0].count,
		};

		// Both logins press at once, and a login that already has a channel takes no second one.
		await signIn({ subject: "302", email: "twice@example.invalid", verified: false });
		const twice = await signInWithCode("twice@example.invalid");
		const { joinTwitchLogin } = await import("@/server/join-logins");
		const [{ user_id: twitchUserId }] = await rows("SELECT user_id FROM auth.account WHERE account_id='302'");
		const emailUserId = (await userOf(twice))!;
		const race = await Promise.all([1, 2].map(() => joinTwitchLogin({ twitchId: "302", twitchUserId, emailUserId })));
		await signIn({ subject: "303", email: "third@example.invalid", verified: false });
		const second303 = await connect({ subject: "303", email: "third@example.invalid", verified: false }, twice);
		// A login with its own confirmed email is never joined, also not by someone with a recent email sign-in.
		await signIn({ subject: "304", email: "separate@example.invalid" });
		const stranger = await signInWithCode("stranger@example.invalid");
		const taken304 = await connect({ subject: "304", email: "separate@example.invalid" }, stranger);
		results.joinLimits = { race: race.sort(), creators: (await login("twice@example.invalid"))!.creators.length, second: outcome(second303), separate: outcome(taken304), owner: (await login("separate@example.invalid"))!.twitch, stranger: await login("stranger@example.invalid") };

		// An unverified Twitch account that never used Clipify connects as well.
		results.firstConnection = { callback: outcome(await connect({ subject: "305", email: "other@example.invalid", verified: false }, stranger)), login: await login("stranger@example.invalid") };

		results.references = (await rows(`SELECT n.nspname||'.'||t.relname||'.'||a.attname AS name FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=c.conkey[1] WHERE c.contype='f' AND c.confrelid='auth."user"'::regclass ORDER BY 1`)).map((row) => row.name);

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
