import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { oAuthProxy } from "better-auth/plugins";
import { autopostSocialProviders } from "@/auth/autopost-providers";
import { createMcpPostgresFixture } from "./postgres";

const PRODUCTION = "https://clipify.us";
const PREVIEW = "https://beta-640.clipify.cloud.thedannicraft.de";

async function main() {
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, {
		DATABASE_URL: fixture.url,
		APP_ENV: "test",
		NEXT_PUBLIC_BASE_URL: PREVIEW,
		BETTER_AUTH_SECRET: "isolated-autopost-auth-secret-32-characters",
		OAUTH_PROXY_SECRET: "isolated-autopost-proxy-secret-32-characters",
		TWITCH_CLIENT_ID: "fixture-client",
		TWITCH_CLIENT_SECRET: "fixture-secret",
		DISABLE_BACKGROUND_JOBS: "true",
		DISCORD_CLIENT_ID: "discord-client",
		DISCORD_CLIENT_SECRET: "discord-secret",
		DISCORD_BOT_TOKEN: "discord-bot",
		TIKTOK_CLIENT_KEY: "tiktok-key",
		TIKTOK_CLIENT_SECRET: "tiktok-secret",
	});
	for (const name of ["COOLIFY_URL", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]) delete process.env[name];
	const previousFetch = globalThis.fetch;
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		switch (url.host + url.pathname) {
			case "discord.com/api/oauth2/token":
				return Response.json({ access_token: "discord-access", token_type: "Bearer", expires_in: 604800, scope: "identify bot applications.commands", guild: { id: "100000000000000001", name: "Fixture server" } });
			case "discord.com/api/v10/users/@me":
				return Response.json({ id: "200000000000000001", username: "fixture" });
			case "open.tiktokapis.com/v2/oauth/token/":
				return Response.json({ access_token: "tiktok-access", refresh_token: "tiktok-refresh", expires_in: 86400, refresh_expires_in: 31536000, open_id: "tiktok-open-id", scope: "user.info.basic,video.publish", token_type: "Bearer" });
			case "open.tiktokapis.com/v2/user/info/":
				return Response.json({ data: { user: { open_id: "tiktok-open-id", display_name: "Fixture Tok" } }, error: { code: "ok" } });
		}
		throw new Error(`Unexpected request to ${url.host}${url.pathname}`);
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { dbPool } = await import("@/db/client");
	try {
		assert.deepEqual(autopostSocialProviders({}), {});
		await fixture.pool.query("INSERT INTO auth.\"user\"(id,name,email,email_verified) VALUES('actor','Fixture','actor@example.invalid',true)");
		const context = await auth.$context;
		const session = await context.internalAdapter.createSession("actor", false, {}, true);
		assert(session);
		const sessionCookie = `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${createHmac("sha256", context.secret).update(session.token).digest("base64")}`)}`;
		const production = betterAuth({ ...auth.options, baseURL: PRODUCTION, plugins: [oAuthProxy({ currentURL: PRODUCTION, productionURL: PRODUCTION, secret: process.env.OAUTH_PROXY_SECRET, maxAge: 60 })] });
		const returned: string[] = [];
		for (const provider of Object.keys(autopostSocialProviders()))
			for (const path of ["sign-in/social", "link-social"]) {
				const signedIn = path === "link-social" ? [sessionCookie] : [];
				const started = await auth.handler(new Request(`${PREVIEW}/api/auth/${path}`, { method: "POST", headers: { origin: PREVIEW, "content-type": "application/json", cookie: signedIn.join("; ") }, body: JSON.stringify({ provider, callbackURL: "/dashboard", errorCallbackURL: `${PREVIEW}/dashboard` }) }));
				assert.equal(started.status, 200);
				const authorize = new URL((await started.json()).url);
				const proxied = provider !== "discord";
				assert.equal(authorize.searchParams.get("redirect_uri"), `${proxied ? PRODUCTION : PREVIEW}/api/auth/callback/${provider}`);
				const cookies = [...signedIn, ...started.headers.getSetCookie().map((value) => value.split(";")[0])].join("; ");
				const answer = `/api/auth/callback/${provider}?${new URLSearchParams({ code: "fixture-code", state: authorize.searchParams.get("state")! })}`;
				let location = `${PREVIEW}${answer}`;
				if (proxied) {
					location = (await production.handler(new Request(`${PRODUCTION}${answer}`))).headers.get("location")!;
					assert(location.startsWith(`${PREVIEW}/api/auth/callback/${provider}/oauth-proxy?`), `${provider} did not return to the preview`);
				}
				const finished = await auth.handler(new Request(location, { headers: { cookie: cookies } }));
				assert(new URL(finished.headers.get("location")!, PREVIEW).searchParams.get("error"), `${provider} must be refused by ${path}`);
				if (!returned.includes(provider)) returned.push(provider);
			}
		assert.equal((await fixture.pool.query('SELECT count(*)::int AS count FROM auth."user"')).rows[0].count, 1);
		const admitted = (await fixture.pool.query("SELECT count(*)::int AS count FROM auth.account")).rows[0].count;
		process.stdout.write(JSON.stringify({ returned, admitted }) + "\n");
	} finally {
		globalThis.fetch = previousFetch;
		await dbPool.end();
		await fixture.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
