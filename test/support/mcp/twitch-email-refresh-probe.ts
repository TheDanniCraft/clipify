import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { createMcpPostgresFixture } from "./postgres";

type TwitchIdentity = { subject: string; email: string; verified?: boolean };

/** Drives "Refresh from Twitch" through the installed routes, directly or through the OAuth proxy. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	const preview = process.argv[2] === "preview";
	const origin = preview ? "https://beta-519.clipify.cloud.thedannicraft.de" : "https://clipify.us";
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: origin, BETTER_AUTH_SECRET: "isolated-sign-in-auth-secret-32-characters", OAUTH_PROXY_SECRET: "isolated-sign-in-proxy-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", USESEND_API_KEY: "" });
	delete process.env.COOLIFY_URL;
	let identity: TwitchIdentity;
	globalThis.fetch = (async (value: RequestInfo | URL) => {
		assert.equal(String(value), "https://api.twitch.tv/helix/users");
		return Response.json({ data: [{ id: identity.subject, created_at: "2012-04-15T13:45:00.000Z", display_name: `Twitch${identity.subject}`, profile_image_url: `https://example.invalid/${identity.subject}.png` }] });
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { approveEmailRefresh } = await import("@/auth/providers/twitch-email-refresh");
	const { dbPool } = await import("@/db/client");
	const rows = async (query: string, values: unknown[] = []) => (await fixture.pool.query(query, values)).rows;
	try {
		const remote = preview ? betterAuth({ ...auth.options, baseURL: "https://clipify.us", plugins: [oAuthProxy({ currentURL: "https://clipify.us", productionURL: "https://clipify.us", secret: process.env.OAUTH_PROXY_SECRET, maxAge: 60 })] }) : auth;
		for (const instance of new Set([auth, remote])) {
			const provider = (await instance.$context).socialProviders.find((item) => typeof item !== "function" && item.id === "twitch");
			assert(provider && typeof provider !== "function");
			provider.validateAuthorizationCode = async () => ({ accessToken: "fixture-access", refreshToken: "fixture-refresh", accessTokenExpiresAt: new Date(Date.now() + 3600000), scopes: ["openid", "user:read:email"] });
			provider.getUserInfo = async () => {
				const name = `Twitch${identity.subject}`;
				const verified = identity.verified !== false;
				return { user: { name, email: identity.email, emailVerified: verified }, data: { sub: identity.subject, preferred_username: name, email: identity.email, email_verified: verified } };
			};
		}
		const cookiesOf = (response: Response) =>
			response.headers
				.getSetCookie()
				.map((value) => value.split(";")[0])
				.filter((value) => !value.endsWith("="))
				.join("; ");
		async function twitch(path: string, next: TwitchIdentity, body: Record<string, unknown>, cookie = "") {
			identity = next;
			await rows('DELETE FROM auth."rate_limit"');
			const started = await auth.handler(new Request(`${origin}/api/auth${path}`, { method: "POST", headers: { origin, cookie, "Content-Type": "application/json" }, body: JSON.stringify({ provider: "twitch", ...body }) }));
			assert.equal(started.status, 200);
			const browser = [cookie, cookiesOf(started)].filter(Boolean).join("; ");
			const state = new URL((await started.json()).url).searchParams.get("state")!;
			let response = await remote.handler(new Request(`https://clipify.us/api/auth/callback/twitch?code=fixture-code&state=${encodeURIComponent(state)}`, { headers: preview ? {} : { cookie: browser } }));
			if (preview) response = await auth.handler(new Request(response.headers.get("location")!, { headers: { cookie: browser } }));
			const target = new URL(response.headers.get("location")!, origin);
			return { outcome: target.searchParams.get("error") ?? target.searchParams.get("twitchEmail"), cookie: cookiesOf(response) };
		}
		const signIn = (next: TwitchIdentity) => twitch("/sign-in/social", next, { callbackURL: "/dashboard", errorCallbackURL: "/login" });
		const owner = (await signIn({ subject: "100", email: "old@example.invalid" })).cookie;
		await signIn({ subject: "200", email: "other@example.invalid" });
		const [{ id }] = await rows("SELECT id FROM auth.\"user\" WHERE email='old@example.invalid'");
		const approve = async (email = "old@example.invalid") => approveEmailRefresh(await auth.$context, { id, email });
		const refresh = async (next: TwitchIdentity) => (await twitch("/link-social", next, { callbackURL: "/dashboard/settings/security?twitchEmail=updated", errorCallbackURL: "/dashboard/settings/security?twitchEmail=failed", additionalData: { emailRefresh: true } }, owner)).outcome;
		const saved = async () => ({
			login: (await rows('SELECT email, email_verified AS verified FROM auth."user" WHERE id=$1', [id]))[0],
			profile: (await rows("SELECT email FROM users WHERE id='100'"))[0].email,
			accounts: (await rows("SELECT account_id FROM auth.account WHERE user_id=$1 ORDER BY account_id", [id])).map((row) => row.account_id),
			notices: (await rows("SELECT recipient FROM notification_outbox WHERE payload->>'change'='email-changed' ORDER BY recipient")).map((row) => row.recipient),
		});
		const wanted = { subject: "100", email: "New@example.invalid" };
		const results: Record<string, unknown> = {};

		// Without the code from the current address, or with one for an earlier address, Twitch alone changes nothing.
		const unconfirmed = await refresh(wanted);
		await approve("earlier@example.invalid");
		const outdated = await refresh(wanted);
		await approve();
		await rows("UPDATE auth.verification SET expires_at=now()-interval '1 minute' WHERE identifier LIKE 'twitch-email-refresh:%'");
		const expired = await refresh(wanted);
		await approve();
		results.refused = { unconfirmed, outdated, expired, unverified: await refresh({ ...wanted, verified: false }), otherLogin: await refresh({ subject: "200", email: "other@example.invalid" }), unknownTwitch: await refresh({ subject: "300", email: "new@example.invalid" }), inUse: await refresh({ subject: "100", email: "Other@example.invalid" }), unchanged: await refresh({ subject: "100", email: "Old@example.invalid" }), saved: await saved() };

		// A normal sign-in with a changed Twitch email never touches the account email.
		await signIn(wanted);
		results.signIn = await saved();

		// A Runner connection on the same account keeps its own, wider token.
		await rows("UPDATE auth.account SET scope='channel:read:stream_key,channel:manage:broadcast', access_token='runner-token' WHERE user_id=$1", [id]);
		const updated = await refresh(wanted);
		const [account] = await rows("SELECT access_token FROM auth.account WHERE user_id=$1", [id]);
		results.updated = { outcome: updated, saved: await saved(), runnerTokenKept: account.access_token === "runner-token", again: await refresh({ subject: "100", email: "third@example.invalid" }) };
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
