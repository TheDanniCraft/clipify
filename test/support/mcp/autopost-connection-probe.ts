import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { genericOAuth, oAuthProxy } from "better-auth/plugins";
import { autopostGenericProviders, autopostProviderConfiguration, autopostSocialProviders, type AutopostAccountProvider } from "@/auth/autopost-providers";
import { createMcpPostgresFixture } from "./postgres";

async function main() {
	const fixture = await createMcpPostgresFixture();
	const preview = process.argv[2] === "preview";
	const origin = preview ? "https://beta-640.clipify.cloud.thedannicraft.de" : "https://clipify.us";
	Object.assign(process.env, {
		DATABASE_URL: fixture.url,
		APP_ENV: "test",
		NEXT_PUBLIC_BASE_URL: origin,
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
		INSTAGRAM_APP_ID: "instagram-app",
		INSTAGRAM_APP_SECRET: "instagram-secret",
	});
	for (const name of ["COOLIFY_URL", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]) delete process.env[name];
	const previousFetch = globalThis.fetch;
	const world = { guild: "100000000000000001" as string | null, discordUser: "200000000000000001", tiktokScope: "user.info.basic,video.publish", instagramType: "BUSINESS", tiktokRefreshes: 0, instagramRefreshes: 0, revoked: [] as (string | null)[], redirects: [] as (string | null)[] };
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		const body = new URLSearchParams(input instanceof Request ? await input.text() : String(init?.body ?? ""));
		const key = url.host + url.pathname;
		if (key === "discord.com/api/oauth2/token") {
			world.redirects.push(body.get("redirect_uri"));
			return Response.json({ access_token: "discord-access", refresh_token: "discord-refresh", token_type: "Bearer", expires_in: 604800, scope: "identify bot applications.commands", ...(world.guild ? { guild: { id: world.guild, name: `Server ${world.guild.at(-1)}` } } : {}) });
		}
		if (key === "discord.com/api/v10/users/@me") return Response.json({ id: world.discordUser, username: "fixture" });
		if (key === "open.tiktokapis.com/v2/oauth/token/") {
			assert.equal(body.get("client_key"), "tiktok-key");
			assert.equal(body.get("client_secret"), "tiktok-secret");
			if (body.get("grant_type") === "refresh_token") {
				world.tiktokRefreshes++;
				assert.equal(body.get("refresh_token"), "tiktok-refresh");
				return Response.json({ access_token: "tiktok-access-2", refresh_token: "tiktok-refresh-2", expires_in: 86400, refresh_expires_in: 31536000, open_id: "tiktok-open-id", scope: world.tiktokScope, token_type: "Bearer" });
			}
			world.redirects.push(body.get("redirect_uri"));
			return Response.json({ access_token: "tiktok-access", refresh_token: "tiktok-refresh", expires_in: 86400, refresh_expires_in: 31536000, open_id: "tiktok-open-id", scope: world.tiktokScope, token_type: "Bearer" });
		}
		if (key === "open.tiktokapis.com/v2/oauth/revoke/") {
			assert.equal(body.get("client_key"), "tiktok-key");
			world.revoked.push(body.get("token"));
			return Response.json({});
		}
		if (key === "open.tiktokapis.com/v2/user/info/") return Response.json({ data: { user: { open_id: "tiktok-open-id", display_name: "Fixture Tok" } }, error: { code: "ok" } });
		if (key === "api.instagram.com/oauth/access_token") {
			world.redirects.push(body.get("redirect_uri"));
			return Response.json({ access_token: "instagram-short", user_id: 17, permissions: "instagram_business_basic" });
		}
		if (key === "graph.instagram.com/access_token") return Response.json({ access_token: "instagram-long", token_type: "bearer", expires_in: 5184000 });
		if (key === "graph.instagram.com/refresh_access_token") {
			world.instagramRefreshes++;
			return Response.json({ access_token: "instagram-long-2", token_type: "bearer", expires_in: 5184000 });
		}
		if (key === "graph.instagram.com/v23.0/me") return Response.json({ id: "17", user_id: "17841400000000001", username: "fixture", account_type: world.instagramType });
		throw new Error(`Unexpected request to ${key}`);
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { dbPool } = await import("@/db/client");
	try {
		assert.deepEqual(autopostGenericProviders({}), []);
		assert.deepEqual(autopostSocialProviders({}), {});
		assert.equal(autopostProviderConfiguration("discord", { DISCORD_CLIENT_ID: "id", DISCORD_CLIENT_SECRET: "secret" }), null);
		const query = fixture.pool.query.bind(fixture.pool) as (text: string, values?: unknown[]) => Promise<{ rows: any[] }>;
		await query("INSERT INTO auth.\"user\"(id,name,email,email_verified) VALUES('actor','Fixture','actor@example.invalid',true),('other','Other','other@example.invalid',true)");
		await query("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('creator','actor@example.invalid','Fixture','','user','pro')");
		await query("INSERT INTO auth.organization(id,name,slug,created_at) VALUES('creator-org','Fixture','fixture',now())");
		await query("INSERT INTO creator_accounts(creator_id,organization_id,status) VALUES('creator','creator-org','active')");
		await query("INSERT INTO auth.member(id,organization_id,user_id,role,created_at) VALUES('member','creator-org','actor','owner',now())");
		const context = await auth.$context;
		const session = await context.internalAdapter.createSession("actor", false, { activeOrganizationId: "creator-org" }, true);
		assert(session);
		const signed = session.token + "." + createHmac("sha256", context.secret).update(session.token).digest("base64");
		const cookie = context.authCookies.sessionToken.name + "=" + encodeURIComponent(signed);
		const production = preview ? betterAuth({ ...auth.options, baseURL: "https://clipify.us", plugins: [genericOAuth({ config: autopostGenericProviders() }), oAuthProxy({ currentURL: "https://clipify.us", productionURL: "https://clipify.us", secret: process.env.OAUTH_PROXY_SECRET, maxAge: 60 })] }) : auth;
		const { autopostLinkRequest, beginAutopostConnection, completeAutopostConnection } = await import("@/server/autopost/oauth");
		const { disconnectAutopostConnection } = await import("@/server/autopost/manage");
		const { withAutopostConnection } = await import("@/server/autopost/connections");
		const principal = { kind: "session" as const, authUserId: "actor", sessionId: session.id, authenticatedAt: session.createdAt, organizationId: "creator-org" };

		async function visit(provider: AutopostAccountProvider, path: "link-social" | "sign-in/social", body: unknown, answer: Record<string, string> = { code: "fixture-code" }) {
			const signedIn: Record<string, string> = path === "link-social" ? { cookie } : {};
			const started = await auth.handler(new Request(`${origin}/api/auth/${path}`, { method: "POST", headers: { origin, "content-type": "application/json", ...signedIn }, body: JSON.stringify(body) }));
			assert.equal(started.status, 200);
			const authorize = new URL((await started.json()).url);
			const cookies = [signedIn.cookie, ...started.headers.getSetCookie().map((value) => value.split(";")[0])].filter(Boolean).join("; ");
			// Discord answers 400 to request lines above 4094 bytes.
			assert(`GET ${authorize.pathname}${authorize.search} HTTP/1.1`.length < 3950, `${provider} address is too long`);
			// Previews have their own Discord app, so Discord returns to them directly.
			const proxied = preview && provider !== "discord";
			const callback = `${proxied ? "https://clipify.us" : origin}/api/auth/callback/${provider}`;
			assert.equal(authorize.searchParams.get("redirect_uri"), callback);
			// Production keeps TikTok closed, but it still has to answer callbacks for previews.
			if (proxied) process.env.APP_ENV = "production";
			let returned = await (proxied ? production : auth).handler(new Request(`${callback}?${new URLSearchParams({ ...answer, state: authorize.searchParams.get("state")! })}`, { headers: proxied ? {} : { cookie: cookies } })).finally(() => (process.env.APP_ENV = "test"));
			assert.equal(returned.status, 302);
			if (proxied && returned.headers.get("location")!.startsWith(`${origin}/api/auth/callback/${provider}/oauth-proxy?`)) returned = await auth.handler(new Request(returned.headers.get("location")!, { headers: { cookie: cookies } }));
			assert.equal(returned.status, 302);
			return { authorize, location: new URL(returned.headers.get("location")!, origin), setsSession: returned.headers.getSetCookie().some((value) => value.startsWith(context.authCookies.sessionToken.name + "=") && !/max-age=0/i.test(value)) };
		}
		async function connect(provider: AutopostAccountProvider, answer?: Record<string, string>) {
			const begun = await beginAutopostConnection(principal, { ownerId: "creator", provider }, fixture.db, new Headers({ cookie, origin }));
			assert(begun.success, JSON.stringify(begun));
			// The intent only travels inside Better Auth's private state, so the browser request is repeated with it.
			const { value } = (await query("SELECT value FROM auth.verification WHERE value LIKE '%autopostConnectionIntent%' ORDER BY created_at DESC LIMIT 1")).rows[0];
			const intent = JSON.parse(value).autopostConnectionIntent as string;
			const visited = await visit(provider, "link-social", autopostLinkRequest(provider, origin, intent), answer);
			assert.equal(visited.location.origin + visited.location.pathname, `${origin}/automations/connect/${provider}`);
			const error = visited.location.searchParams.get("error");
			return { ...visited, error, result: await completeAutopostConnection(principal, provider, fixture.db) };
		}
		const accounts = async (provider: string) => (await query("SELECT id,account_id,user_id,access_token,refresh_token FROM auth.account WHERE provider_id=$1 ORDER BY account_id", [provider])).rows;
		const connections = async (provider: string) => (await query("SELECT id,external_id,name,auth_account_id FROM autopost_connections WHERE provider=$1 ORDER BY external_id", [provider])).rows;
		const token = (connectionId: string) => withAutopostConnection("creator", connectionId, new AbortController().signal, async ({ accessToken }) => accessToken);

		// Discord: the bot joins the chosen server and no personal tokens are kept.
		const discord = await connect("discord");
		assert.equal(discord.error, null);
		assert(discord.result.success);
		assert.deepEqual(discord.authorize.searchParams.get("scope")!.split(" ").sort(), ["applications.commands", "bot", "identify"]);
		assert.equal(discord.authorize.searchParams.get("permissions"), String(1024 | 2048 | 16384 | 32768));
		assert.equal(discord.authorize.searchParams.get("integration_type"), "0");
		assert.deepEqual(
			(await connections("discord")).map(({ external_id, name }) => [external_id, name]),
			[["100000000000000001", "Server 1"]],
		);
		assert.deepEqual(
			(await accounts("discord")).map(({ access_token, refresh_token }) => [access_token, refresh_token]),
			[[null, null]],
		);
		// Each result is handed out once.
		assert.deepEqual(await completeAutopostConnection(principal, "discord", fixture.db), { success: false, code: "expired" });
		// The same person can add a second server, and reconnecting a server updates it.
		world.guild = "100000000000000002";
		assert((await connect("discord")).result.success);
		assert((await connect("discord")).result.success);
		assert.equal((await connections("discord")).length, 2);
		assert.equal((await accounts("discord")).length, 2);
		world.guild = null;
		assert.equal((await connect("discord")).error, "discord_install_failed");
		world.guild = "100000000000000001";
		assert.equal((await connect("discord", { error: "access_denied" })).error, "access_denied");

		// TikTok: comma separated scopes, then an early refresh that rotates both tokens once.
		world.tiktokScope = "user.info.basic";
		assert.equal((await connect("tiktok")).error, "tiktok_scope_missing");
		assert.equal((await accounts("tiktok")).length, 0);
		world.tiktokScope = "user.info.basic,video.publish";
		const tiktok = await connect("tiktok");
		assert(tiktok.result.success, JSON.stringify(tiktok));
		assert.equal(tiktok.authorize.searchParams.get("client_key"), "tiktok-key");
		assert.equal(tiktok.authorize.searchParams.get("scope"), "user.info.basic,video.publish");
		assert.equal(await token(tiktok.result.connectionId), "tiktok-access");
		const [tiktokAccount] = await accounts("tiktok");
		assert(!tiktokAccount.access_token.includes("tiktok-access"));
		await query("UPDATE auth.account SET access_token_expires_at=now()+interval '2 minutes' WHERE id=$1", [tiktokAccount.id]);
		assert.deepEqual(await Promise.all([token(tiktok.result.connectionId), token(tiktok.result.connectionId)]), ["tiktok-access-2", "tiktok-access-2"]);
		assert.equal(world.tiktokRefreshes, 1);

		// A refresh that fails once is tried again; only an expired sign-in asks for a new connection.
		await query("UPDATE auth.account SET access_token_expires_at=now()-interval '1 minute' WHERE id=$1", [tiktokAccount.id]);
		// The fixture only answers the first refresh token.
		await assert.rejects(token(tiktok.result.connectionId), { code: "tiktok_token_unavailable", retryable: true });
		const [{ refresh_token: storedRefresh }] = await accounts("tiktok");
		await query("UPDATE auth.account SET refresh_token=NULL WHERE id=$1", [tiktokAccount.id]);
		await assert.rejects(token(tiktok.result.connectionId), { code: "tiktok_reconnect_required" });
		await query("UPDATE auth.account SET access_token_expires_at=now()+interval '1 day',refresh_token=$2 WHERE id=$1", [tiktokAccount.id, storedRefresh]);
		// Someone who left the team no longer lends their account to it.
		await query("UPDATE auth.member SET user_id='other' WHERE id='member'");
		await assert.rejects(token(tiktok.result.connectionId), { code: "tiktok_reconnect_required" });
		await query("UPDATE auth.member SET user_id='actor' WHERE id='member'");
		assert.equal(await token(tiktok.result.connectionId), "tiktok-access-2");

		// Instagram: long-lived token, professional accounts only, extended in its last week.
		world.instagramType = "PERSONAL";
		assert.equal((await connect("instagram")).error, "instagram_professional_required");
		world.instagramType = "BUSINESS";
		const instagram = await connect("instagram");
		assert(instagram.result.success, JSON.stringify(instagram));
		assert.equal((await connections("instagram"))[0].name, "@fixture");
		assert.equal(await token(instagram.result.connectionId), "instagram-long");
		await query("UPDATE auth.account SET access_token_expires_at=now()+interval '2 days' WHERE provider_id='instagram'");
		assert.equal(await token(instagram.result.connectionId), "instagram-long-2");
		assert.equal(await token(instagram.result.connectionId), "instagram-long-2");
		assert.equal(world.instagramRefreshes, 1);
		assert(!(await accounts("instagram"))[0].access_token.includes("instagram-long"));
		await query("UPDATE auth.account SET access_token_expires_at=now()-interval '1 day' WHERE provider_id='instagram'");
		globalThis.fetch = ((previous) => (async (input: RequestInfo | URL, init?: RequestInit) => (String(input).includes("refresh_access_token") ? Response.json({ error: {} }, { status: 400 }) : previous(input, init))) as typeof fetch)(globalThis.fetch);
		await assert.rejects(token(instagram.result.connectionId), { code: "instagram_reconnect_required" });

		// Posting accounts never sign anyone in, and cannot be linked outside the Automations page.
		for (const provider of ["discord", "tiktok", "instagram"] as const) {
			const request = { provider, callbackURL: `${origin}/dashboard`, errorCallbackURL: `${origin}/dashboard` };
			const signIn = await visit(provider, "sign-in/social", request);
			assert(signIn.location.searchParams.get("error"), `${provider} must not sign in`);
			assert.equal(signIn.setsSession, false);
			assert.equal((await visit(provider, "link-social", request)).location.searchParams.get("error"), "autopost_link_only");
		}
		assert.equal((await query('SELECT count(*)::int AS count FROM auth."user"')).rows[0].count, 2);
		assert.equal((await query("SELECT count(*)::int AS count FROM auth.session")).rows[0].count, 1);

		// Disconnecting removes the linked account and its tokens.
		assert.deepEqual(await disconnectAutopostConnection(principal, { ownerId: "creator", id: tiktok.result.connectionId }, fixture.db), { success: true });
		assert.equal((await accounts("tiktok")).length, 0);
		assert.deepEqual(world.revoked, ["tiktok-access-2"]);
		await query("INSERT INTO auth.account(id,account_id,provider_id,user_id,updated_at) VALUES('other-tiktok','tiktok-open-id','tiktok','other',now())");
		assert.equal((await connect("tiktok")).error, "account_already_linked_to_different_user");
		assert.equal((await connections("tiktok")).length, 0);
		// Unlinking the account on its own leaves a connection that asks to reconnect.
		await query("DELETE FROM auth.account WHERE provider_id='instagram'");
		await assert.rejects(token(instagram.result.connectionId), { code: "instagram_reconnect_required" });

		// Meta reports that someone removed Clipify, with their ID for this app or the one of the account.
		const { POST: removed } = await import("@/app/api/automations/instagram/removed/route");
		const report = (userId: string, secret = "instagram-secret") => {
			const payload = Buffer.from(`{"algorithm":"HMAC-SHA256","issued_at":1,"user_id":${userId}}`).toString("base64url");
			return removed(new Request(`${origin}/api/automations/instagram/removed`, { method: "POST", body: new URLSearchParams({ signed_request: `${createHmac("sha256", secret).update(payload).digest("base64url")}.${payload}` }) }));
		};
		for (const id of ['"17"', "17841400000000001"]) {
			assert((await connect("instagram")).result.success);
			assert.equal((await report(id, "wrong")).status, 400);
			assert.equal((await report("99")).status, 200);
			assert.deepEqual([(await accounts("instagram")).length, (await connections("instagram")).length], [1, 1]);
			const answer = await report(id);
			assert.equal(answer.status, 200);
			const { url, confirmation_code: code } = await answer.json();
			assert.equal(url, `${origin}/legal/privacy-requests#instagram`);
			assert.match(code, /^[a-f0-9]{16}$/);
			assert.deepEqual([(await accounts("instagram")).length, (await connections("instagram")).length], [0, 0]);
		}
		assert((await connections("discord")).length > 0);

		assert((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.email === "actor@example.invalid");
		assert(world.redirects.every((redirect) => redirect === `${origin}/api/auth/callback/discord` || /^https:\/\/clipify\.us\/api\/auth\/callback\/(tiktok|instagram)$/.test(redirect ?? "")));
		process.stdout.write(JSON.stringify({ connected: 3, signInBlocked: true, tokensRotated: true, disconnected: true }) + "\n");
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
