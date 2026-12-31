import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { createMcpPostgresFixture } from "./postgres";
import { twitchUserInfo } from "./twitch-profile";

type TwitchIdentity = { subject: string; email?: string; verified: boolean };

/** Signs in through the installed Better Auth routes, directly or through the OAuth proxy, and reports what each attempt left behind. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	const preview = process.argv[2] === "preview";
	const origin = preview ? "https://beta-519.clipify.cloud.thedannicraft.de" : "https://clipify.us";
	const twitchCallback = "https://clipify.us/api/auth/callback/twitch";
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: origin, BETTER_AUTH_SECRET: "isolated-sign-in-auth-secret-32-characters", OAUTH_PROXY_SECRET: "isolated-sign-in-proxy-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", USESEND_API_KEY: "" });
	delete process.env.COOLIFY_URL;
	let identity: TwitchIdentity;
	let twitchRefresh: () => Response = () => assert.fail("Unexpected token refresh");
	let revokedToken: string | null = null;
	globalThis.fetch = (async (value: RequestInfo | URL, init?: RequestInit) => {
		if (String(value) === "https://id.twitch.tv/oauth2/token") return twitchRefresh();
		const refused = revokedToken !== null && new Headers(init?.headers).get("authorization")?.endsWith(` ${revokedToken}`);
		if (refused) return Response.json({ status: 401, message: "invalid access token" }, { status: 401 });
		if (String(value) === "https://id.twitch.tv/oauth2/validate") return Response.json({ expires_in: 3600 });
		assert.equal(String(value), "https://api.twitch.tv/helix/users");
		return Response.json({ data: [{ id: identity.subject, created_at: "2012-04-15T13:45:00.000Z" }] });
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { dbPool } = await import("@/db/client");
	try {
		const remote = preview ? betterAuth({ ...auth.options, baseURL: "https://clipify.us", plugins: [oAuthProxy({ currentURL: "https://clipify.us", productionURL: "https://clipify.us", secret: process.env.OAUTH_PROXY_SECRET, maxAge: 60 })] }) : auth;
		for (const instance of new Set([auth, remote])) {
			const provider = (await instance.$context).socialProviders.find((item) => typeof item !== "function" && item.id === "twitch");
			assert(provider && typeof provider !== "function");
			provider.validateAuthorizationCode = async () => ({ accessToken: "fixture-access", refreshToken: "fixture-refresh", accessTokenExpiresAt: new Date(Date.now() + 3600000), scopes: ["openid", "user:read:email"] });
			provider.getUserInfo = async () => twitchUserInfo(provider, identity);
		}
		const cookiesOf = (response: Response) =>
			response.headers
				.getSetCookie()
				.map((value) => value.split(";")[0])
				.join("; ");
		async function signIn(next: TwitchIdentity) {
			identity = next;
			// Each attempt is its own browser; the endpoint's rate limit is covered elsewhere.
			await fixture.pool.query('DELETE FROM auth."rate_limit"');
			const started = await auth.handler(new Request(`${origin}/api/auth/sign-in/social`, { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ provider: "twitch", callbackURL: "/dashboard", errorCallbackURL: "/login?returnUrl=%2Fdashboard" }) }));
			assert.equal(started.status, 200);
			const cookie = cookiesOf(started);
			const state = new URL((await started.json()).url).searchParams.get("state")!;
			let response = await remote.handler(new Request(`${twitchCallback}?code=fixture-code&state=${encodeURIComponent(state)}`, { headers: preview ? {} : { cookie } }));
			if (preview) {
				const completion = response.headers.get("location")!;
				assert(completion.startsWith(`${origin}/api/auth/callback/twitch/oauth-proxy?`));
				response = await auth.handler(new Request(completion, { headers: { cookie } }));
			}
			const location = response.headers.get("location");
			const target = location ? new URL(location, origin) : null;
			const session = await auth.api.getSession({ headers: new Headers({ cookie: cookiesOf(response) }) });
			const { rows } = await fixture.pool.query(`SELECT u.email,u.email_verified AS verified,l.creator_id AS creator,c.email AS contact,c.email_unconfirmed AS unconfirmed FROM auth.account a JOIN auth."user" u ON u.id=a.user_id LEFT JOIN creator_identity_links l ON l.auth_user_id=u.id LEFT JOIN users c ON c.id=l.creator_id WHERE a.provider_id='twitch' AND a.account_id=$1`, [next.subject]);
			return { status: response.status, path: target?.pathname ?? null, error: target?.searchParams.get("error") ?? null, returnUrl: target?.searchParams.get("returnUrl") ?? null, signedIn: Boolean(session), account: rows[0] ?? null };
		}
		async function seedUser(id: string, email: string, verified: boolean, subject?: string) {
			await fixture.pool.query('INSERT INTO auth."user"(id,name,email,email_verified) VALUES($1,$2,$3,$4)', [id, "Fixture", email, verified]);
			if (subject) await fixture.pool.query("INSERT INTO auth.account(id,account_id,provider_id,user_id,updated_at) VALUES($1,$2,'twitch',$3,now())", [`${id}-account`, subject, id]);
		}
		/** The owner of an address proves it with an emailed code, as on the editor sign-in page. */
		async function signInWithEmailCode(email: string) {
			const otp = await auth.api.createVerificationOTP({ body: { email, type: "sign-in" } });
			const response = await auth.handler(new Request(`${origin}/api/auth/sign-in/email-otp`, { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, otp }) }));
			const session = await auth.api.getSession({ headers: new Headers({ cookie: cookiesOf(response) }) });
			const { rows } = await fixture.pool.query("SELECT account_id FROM auth.account WHERE user_id=$1", [session?.user.id]);
			return { status: response.status, email: session?.user.email ?? null, verified: session?.user.emailVerified ?? null, accounts: rows.map((row) => row.account_id) };
		}
		const welcomed = async () => (await fixture.pool.query("SELECT recipient FROM notification_outbox WHERE event_type='welcome'")).rows;
		const results: Record<string, unknown> = {};

		const fresh = { subject: "101", email: "fresh@example.invalid" };
		results.firstUnverified = await signIn({ ...fresh, verified: false });
		results.repeatUnverified = await signIn({ ...fresh, verified: false });
		results.welcomedUnverified = await welcomed();
		results.afterVerifying = await signIn({ ...fresh, verified: true });
		// A confirmed login never changes its address because Twitch reports another one.
		results.establishedUnverified = await signIn({ subject: "101", email: "changed@example.invalid", verified: false });
		results.missingEmail = await signIn({ subject: "199", verified: false });

		// Earlier releases saved the auth user and Twitch account before rejecting the email.
		await seedUser("leftover", "leftover@example.invalid", false, "102");
		results.leftoverUnverified = await signIn({ subject: "102", email: "leftover@example.invalid", verified: false });
		results.leftoverVerified = await signIn({ subject: "102", email: "Leftover@example.invalid", verified: true });

		await seedUser("renamed", "before@example.invalid", false, "103");
		results.leftoverOtherEmail = await signIn({ subject: "103", email: "After@example.invalid", verified: true });

		// An address that signs in by email is never joined or shared through Twitch, verified or not.
		await seedUser("owner", "owned@example.invalid", true);
		await seedUser("blocked", "blocked@example.invalid", false, "104");
		results.leftoverTakenEmail = await signIn({ subject: "104", email: "owned@example.invalid", verified: true });
		results.emailOwnedByOtherUser = await signIn({ subject: "105", email: "owned@example.invalid", verified: true });
		results.unverifiedOwnedByOtherUser = await signIn({ subject: "105", email: "Owned@example.invalid", verified: false });

		// An unverified address reserves nothing: its owner still gets it, and both channels keep working.
		await signIn({ subject: "106", email: "claimed@example.invalid", verified: false });
		results.ownerAfterClaim = await signIn({ subject: "107", email: "claimed@example.invalid", verified: true });
		results.claimAfterOwner = await signIn({ subject: "106", email: "claimed@example.invalid", verified: false });

		// An earlier release saved the address without proof, and its owner arrives through Twitch.
		await seedUser("squatter", "squatted@example.invalid", false, "120");
		results.ownerOverLeftover = await signIn({ subject: "121", email: "squatted@example.invalid", verified: true });
		results.leftoverAfterOwner = await signIn({ subject: "120", email: "squatted@example.invalid", verified: false });

		// Proving the address by email opens a separate login and stops the unproven Twitch account.
		await signIn({ subject: "108", email: "coded@example.invalid", verified: false });
		results.codeAfterClaim = await signInWithEmailCode("coded@example.invalid");
		results.refusedAfterCode = await signIn({ subject: "108", email: "coded@example.invalid", verified: false });
		results.verifiedAfterCode = await signIn({ subject: "108", email: "coded@example.invalid", verified: true });

		// The address owner must not share a login with a Twitch account saved by an earlier release.
		await seedUser("unproven", "unproven@example.invalid", false, "109");
		results.codeOverLeftover = await signInWithEmailCode("unproven@example.invalid");
		results.leftoverAfterCode = await signIn({ subject: "109", email: "unproven@example.invalid", verified: false });

		// One person, three verified channels on one address.
		results.channels = [];
		for (const subject of ["110", "111", "112"]) (results.channels as unknown[]).push(await signIn({ subject, email: "channels@example.invalid", verified: true }));
		results.codeForChannels = await signInWithEmailCode("channels@example.invalid");

		// Settings: a Twitch-only login confirms an address with a code.
		const { applyConfirmedEmail } = await import("@/server/confirm-contact-email");
		const context = await auth.$context;
		const loginOf = async (subject: string) => (await fixture.pool.query("SELECT user_id FROM auth.account WHERE provider_id='twitch' AND account_id=$1", [subject])).rows[0].user_id as string;
		const saved = async (subject: string) => (await fixture.pool.query(`SELECT u.email,u.email_verified AS verified,l.creator_id AS creator,c.email AS contact,c.email_unconfirmed AS unconfirmed FROM auth.account a JOIN auth."user" u ON u.id=a.user_id LEFT JOIN creator_identity_links l ON l.auth_user_id=u.id LEFT JOIN users c ON c.id=l.creator_id WHERE a.provider_id='twitch' AND a.account_id=$1`, [subject])).rows[0];
		await signIn({ subject: "130", email: "reported@example.invalid", verified: false });
		results.confirmFree = await applyConfirmedEmail(context, await loginOf("130"), "proven@example.invalid");
		results.confirmedFree = await saved("130");
		results.codeAfterConfirm = await signInWithEmailCode("proven@example.invalid");
		results.twitchAfterConfirm = await signIn({ subject: "130", email: "reported@example.invalid", verified: false });
		// An address that signs in another login only becomes this creator's contact.
		await seedUser("mailer", "mailer@example.invalid", true);
		await signIn({ subject: "131", email: "own131@example.invalid", verified: false });
		results.confirmOwned = await applyConfirmedEmail(context, await loginOf("131"), "mailer@example.invalid");
		results.confirmedOwned = await saved("131");
		// An address an earlier release saved without proof moves to the login that proved it.
		await seedUser("stale", "stale@example.invalid", false, "133");
		await signIn({ subject: "134", email: "own134@example.invalid", verified: false });
		results.confirmOverLeftover = await applyConfirmedEmail(context, await loginOf("134"), "stale@example.invalid");
		results.leftoverReleased = (await fixture.pool.query("SELECT email,email_verified AS verified FROM auth.\"user\" WHERE id='stale'")).rows[0];

		// Delivery: an unconfirmed contact only gets notices about Pro access and a paused account.
		const { recipientStillApplies } = await import("@/server/notifications/eligibility");
		await signIn({ subject: "140", email: "notice@example.invalid", verified: false });
		const noticeCreator = (await saved("140")).creator as string;
		const notice = (event_type: string, recipient = "notice@example.invalid") => ({ id: event_type, event_type, recipient, template_version: "1", payload: { userId: noticeCreator, name: "Private name", reason: "Private reason" } as Record<string, unknown>, dedupe_key: event_type });
		const access = notice("account-access");
		results.deliverUnconfirmed = { access: await recipientStillApplies(access), payload: access.payload, membership: await recipientStillApplies(notice("pro-membership")), badge: await recipientStillApplies(notice("badge")), placeholder: await recipientStillApplies(notice("account-access", "twitch-140@unconfirmed.invalid")) };
		await seedUser("noticeowner", "notice@example.invalid", true);
		results.deliverAfterOwner = await recipientStillApplies(notice("account-access"));
		const provenCreator = (await saved("130")).creator as string;
		results.deliverConfirmed = await recipientStillApplies({ ...notice("pro-membership", "proven@example.invalid"), payload: { userId: provenCreator } });

		// A Runner grant survives sign-ins until Twitch itself refuses it.
		const runnerSignIn = async (refresh: () => Response, revokedEarly = false) => {
			twitchRefresh = refresh;
			revokedToken = revokedEarly ? "runner-access" : null;
			await fixture.pool.query("UPDATE auth.account SET scope='openid,user:read:email,channel:read:stream_key,channel:manage:broadcast',access_token='runner-access',refresh_token='runner-refresh',access_token_expires_at=now() + $1::interval WHERE account_id='150'", [revokedEarly ? "1 hour" : "-1 day"]);
			const attempt = await signIn({ subject: "150", email: "runner@example.invalid", verified: true });
			const [row] = (await fixture.pool.query("SELECT a.scope,a.refresh_token='runner-refresh' AS kept,u.disabled FROM auth.account a JOIN users u ON u.id=a.account_id WHERE a.account_id='150'")).rows;
			return { signedIn: attempt.signedIn, error: attempt.error, runner: row.scope.includes("channel:manage:broadcast"), kept: row.kept, disabled: row.disabled };
		};
		await signIn({ subject: "150", email: "runner@example.invalid", verified: true });
		results.runnerRenewed = await runnerSignIn(() => Response.json({ access_token: "renewed-access", refresh_token: "renewed-refresh", expires_in: 3600, token_type: "bearer" }));
		results.runnerOutage = await runnerSignIn(() => new Response(null, { status: 503 }));
		results.runnerRefused = await runnerSignIn(() => Response.json({ status: 400, message: "Invalid refresh token" }, { status: 400 }));

		// Twitch can also end a grant hours before the saved expiry.
		results.revokedRenewed = await runnerSignIn(() => Response.json({ access_token: "renewed-access", refresh_token: "renewed-refresh", expires_in: 3600, token_type: "bearer" }), true);
		results.revokedRefused = await runnerSignIn(() => Response.json({ status: 400, message: "Invalid refresh token" }, { status: 400 }), true);

		// Nobody can get a code for the address that fills an unconfirmed login.
		const { rows } = await fixture.pool.query("SELECT recipient FROM notification_outbox WHERE recipient LIKE '%unconfirmed.invalid'");
		results.placeholderMail = rows;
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
