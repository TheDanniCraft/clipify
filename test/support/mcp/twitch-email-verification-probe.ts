import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { createMcpPostgresFixture } from "./postgres";

type TwitchIdentity = { subject: string; email: string; verified: boolean };

/** Signs in through the installed Better Auth routes, directly or through the OAuth proxy, and reports what each attempt left behind. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	const preview = process.argv[2] === "preview";
	const origin = preview ? "https://beta-519.clipify.cloud.thedannicraft.de" : "https://clipify.us";
	const twitchCallback = "https://clipify.us/api/auth/callback/twitch";
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: origin, BETTER_AUTH_SECRET: "isolated-sign-in-auth-secret-32-characters", OAUTH_PROXY_SECRET: "isolated-sign-in-proxy-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", USESEND_API_KEY: "" });
	delete process.env.COOLIFY_URL;
	let identity: TwitchIdentity;
	globalThis.fetch = (async (value: RequestInfo | URL) => {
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
			provider.getUserInfo = async () => ({ user: { name: "Fixture", email: identity.email, emailVerified: identity.verified }, data: { sub: identity.subject, preferred_username: "Fixture", email: identity.email, email_verified: identity.verified } });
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
			const { rows } = await fixture.pool.query(`SELECT u.email,u.email_verified AS verified,l.creator_id AS creator,(SELECT email FROM users WHERE id=l.creator_id) AS "creatorEmail" FROM auth.account a JOIN auth."user" u ON u.id=a.user_id LEFT JOIN creator_identity_links l ON l.auth_user_id=u.id WHERE a.provider_id='twitch' AND a.account_id=$1`, [next.subject]);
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
		const results: Record<string, unknown> = {};

		const fresh = { subject: "101", email: "fresh@example.invalid" };
		results.firstUnverified = await signIn({ ...fresh, verified: false });
		results.repeatUnverified = await signIn({ ...fresh, verified: false });
		results.afterVerifying = await signIn({ ...fresh, verified: true });
		// An established creator keeps access when a new Twitch address is still waiting for verification.
		results.establishedUnverified = await signIn({ subject: "101", email: "changed@example.invalid", verified: false });

		// Earlier releases saved the auth user and Twitch account before rejecting the email.
		await seedUser("leftover", "leftover@example.invalid", false, "102");
		results.leftoverUnverified = await signIn({ subject: "102", email: "leftover@example.invalid", verified: false });
		results.leftoverVerified = await signIn({ subject: "102", email: "Leftover@example.invalid", verified: true });

		await seedUser("renamed", "before@example.invalid", false, "103");
		results.leftoverOtherEmail = await signIn({ subject: "103", email: "After@example.invalid", verified: true });

		await seedUser("owner", "owned@example.invalid", true);
		await seedUser("blocked", "blocked@example.invalid", false, "104");
		results.leftoverTakenEmail = await signIn({ subject: "104", email: "owned@example.invalid", verified: true });

		results.emailOwnedByOtherUser = await signIn({ subject: "105", email: "owned@example.invalid", verified: true });

		// A refused sign-up must not reserve the address for someone who never proved it.
		await signIn({ subject: "106", email: "claimed@example.invalid", verified: false });
		results.ownerAfterRefusal = await signIn({ subject: "107", email: "claimed@example.invalid", verified: true });
		await signIn({ subject: "108", email: "coded@example.invalid", verified: false });
		results.codeAfterRefusal = await signInWithEmailCode("coded@example.invalid");
		results.refusedAfterCode = await signIn({ subject: "108", email: "coded@example.invalid", verified: false });

		// The address owner must not share a login with a Twitch account saved by an earlier release.
		await seedUser("unproven", "unproven@example.invalid", false, "109");
		results.codeOverLeftover = await signInWithEmailCode("unproven@example.invalid");
		results.leftoverAfterCode = await signIn({ subject: "109", email: "unproven@example.invalid", verified: false });
		results.users = (await fixture.pool.query('SELECT count(*)::int AS count FROM auth."user"')).rows[0].count;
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
