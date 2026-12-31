import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createMcpPostgresFixture } from "./postgres";

const ORIGIN = "http://127.0.0.1:3000";
const [OWNER, SECOND, HELPER, STRANGER] = ["200000000000000001", "200000000000000002", "200000000000000003", "200000000000000009"];

/** Links a Discord account the way the settings page does, then uses the creator commands with it. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: ORIGIN, BETTER_AUTH_SECRET: "isolated-discord-auth-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", DISCORD_CLIENT_ID: "400000000000000001", DISCORD_CLIENT_SECRET: "discord-secret", DISCORD_BOT_TOKEN: "discord-bot" });
	for (const name of ["COOLIFY_URL", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "OAUTH_PROXY_SECRET"]) delete process.env[name];
	const previousFetch = globalThis.fetch;
	let discord = { id: OWNER, scope: "identify", guild: undefined as undefined | { id: string; name: string } };
	const messages: { to: string; body: string }[] = [];
	let outage = false;
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.pathname === "/api/oauth2/token") return Response.json({ access_token: "discord-access", refresh_token: "discord-refresh", token_type: "Bearer", expires_in: 604800, scope: discord.scope, guild: discord.guild });
		if (url.pathname === "/api/v10/users/@me") return Response.json({ id: discord.id, username: "fixture" });
		if (url.pathname === "/api/v10/users/@me/channels") return outage ? Response.json({ message: "down" }, { status: 503 }) : Response.json({ id: `7${JSON.parse(String(init!.body)).recipient_id}` });
		if (url.pathname.endsWith("/messages")) {
			messages.push({ to: url.pathname.split("/").at(-2)!.slice(1), body: String(init!.body) });
			return Response.json({ id: "1" });
		}
		throw new Error(`Unexpected request to ${url.host}${url.pathname}`);
	}) as typeof fetch;
	const { auth } = await import("@/auth/config");
	const { dbPool } = await import("@/db/client");
	const { handleDiscordInteraction } = await import("@/server/autopost/discord-interactions");
	const { announceWaitingPosts } = await import("@/server/autopost/discord-approvals");
	const { unlinkDiscordPerson } = await import("@/server/autopost/discord-person");
	const { overlaySubscribers } = await import("@store/overlaySubscribers");
	const { recordPlayerRuntime } = await import("@/server/resources/player-runtime");
	const q = (text: string, values: unknown[] = []) => fixture.pool.query(text, values).then((result) => result.rows);
	const context = await auth.$context;
	try {
		for (const [user, role] of [
			["actor", "owner"],
			["helper", "moderator"],
			["other", "owner"],
		] as const) {
			await q('INSERT INTO auth."user"(id,name,email,email_verified) VALUES($1,$1,$2,true)', [user, `${user}@example.invalid`]);
			if (role === "owner") {
				const creator = user === "actor" ? "creator" : "rival";
				await q("INSERT INTO users(id,email,username,avatar,role,plan) VALUES($1,$2,$1,'','user','pro')", [creator, `${user}@example.invalid`]);
				await q("INSERT INTO auth.organization(id,name,slug,created_at) VALUES($1,$1,$1,now())", [`${creator}-org`]);
				await q("INSERT INTO creator_accounts(creator_id,organization_id,status) VALUES($1,$2,'active')", [creator, `${creator}-org`]);
			}
			await q("INSERT INTO auth.member(id,organization_id,user_id,role,created_at) VALUES($1,$2,$1,$3,now())", [user, user === "other" ? "rival-org" : "creator-org", role]);
		}

		await q("INSERT INTO auth.organization_role(id,organization_id,role,permission,created_at) VALUES('role','creator-org','moderator',$1,now())", [JSON.stringify({ overlay: ["read", "control"] })]);

		/** Returns the error the settings page would show, or null. */
		const link = async (user: string, additionalData: object = { discordPerson: true }) => {
			const session = await context.internalAdapter.createSession(user, false, {}, true);
			const cookie = `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${session!.token}.${createHmac("sha256", context.secret).update(session!.token).digest("base64")}`)}`;
			const started = await auth.handler(new Request(`${ORIGIN}/api/auth/link-social`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify({ provider: "discord", callbackURL: "/dashboard/settings", errorCallbackURL: `${ORIGIN}/dashboard/settings`, disableRedirect: true, additionalData }) }));
			assert.equal(started.status, 200);
			const state = new URL((await started.json()).url).searchParams.get("state")!;
			const cookies = [cookie, ...started.headers.getSetCookie().map((value) => value.split(";")[0])].join("; ");
			const finished = await auth.handler(new Request(`${ORIGIN}/api/auth/callback/discord?${new URLSearchParams({ code: "code", state })}`, { headers: { cookie: cookies } }));
			return new URL(finished.headers.get("location")!, ORIGIN).searchParams.get("error");
		};
		const linked = () => q("SELECT account_id,user_id,access_token,refresh_token FROM auth.account ORDER BY user_id");
		discord = { id: OWNER, scope: "identify bot applications.commands", guild: { id: "100000000000000001", name: "Server" } };
		assert(await link("actor"), "adding the bot is not a link to a person");
		discord = { id: OWNER, scope: "identify", guild: undefined };
		assert(await link("actor", {}), "only the settings page links a person");
		assert(await link("actor", { autopostConnectionIntent: "a".repeat(43) }), "a person is not a server");
		assert.deepEqual(await linked(), []);
		discord.id = SECOND;
		assert.equal(await link("actor"), null);
		discord.id = OWNER;
		assert.equal(await link("actor"), null);
		assert.deepEqual(await linked(), [{ account_id: OWNER, user_id: "actor", access_token: null, refresh_token: null }], "only the newest account stays, without tokens");
		assert(await link("other"), "a Discord account belongs to one login");
		discord.id = HELPER;
		assert.equal(await link("helper"), null);

		const ask = async (user: string, data: object, type = 2) => JSON.stringify(await handleDiscordInteraction({ type, user: { id: user }, data }));
		const press = (user: string, custom_id: string, value?: string) => ask(user, { custom_id, ...(value ? { values: [value] } : {}) }, 3);
		assert.match(await ask(STRANGER, { name: "overlay" }), /Link your Clipify account first/);
		assert.match(await ask(STRANGER, { name: "connect" }), /settings\?tab=connections/);
		assert.match(await ask(OWNER, { name: "connect" }), /You can manage \*\*creator\*\*.*messages:off/);
		assert.match(await ask(OWNER, { name: "stats", options: [{ name: "channel", value: "rival" }] }), /You cannot do this for \*\*rival\*\*/);
		assert.match(await ask(OWNER, { name: "stats", options: [{ name: "channel", value: "cr", focused: true }] }, 4), /"choices":\[\{"name":"creator"/);

		// Statistics compare the last 30 days with the 30 before.
		const clip = (id: string, days: number, views: number) => q("INSERT INTO \"twitchCache\"(type,key,value,fetched_at) VALUES('clip',$1,$2,now())", [`clip:creator:${id}`, JSON.stringify({ id, title: `Clip ${id}`, duration: 20, broadcaster_id: "creator", creator_id: "1", creator_name: "fan", created_at: new Date(Date.now() - days * 86_400_000).toISOString(), url: `https://clips.twitch.tv/${id}`, view_count: views })]);
		await clip("NewOne", 2, 1500);
		await clip("NewTwo", 3, 10);
		await clip("Older", 40, 99);
		const stats = await ask(OWNER, { name: "stats" });
		for (const text of [/\*\*2\*\* new clips, 1 in the 30 days before/, /\*\*1,510\*\* views/, /fan \(2\)/]) assert.match(stats, text);

		// The remote only offers what the player can do, and every press is checked again.
		const [overlay, rivalOverlay] = [randomUUID(), randomUUID()];
		assert.match(await ask(OWNER, { name: "overlay" }), /no active overlay yet/);
		await q("INSERT INTO overlays(id,owner_id,name,status,type) VALUES($1,'creator','Main','active','Featured'),($2,'rival','Theirs','active','Featured')", [overlay, rivalOverlay]);
		assert.match(await ask(OWNER, { name: "overlay" }), /Not open in OBS right now.*"disabled":true/);
		const sent: string[] = [];
		overlaySubscribers.set(overlay, new Set([{ role: "overlay", ownerId: "creator", readyState: 1, send: (data: string) => sent.push(data) }]) as never);
		const report = (paused: boolean) => {
			recordPlayerRuntime(overlay, { kind: "heartbeat", playerAttached: true, paused, showPlayer: true, standby: false });
			recordPlayerRuntime(overlay, { kind: "playback_state", paused, showPlayer: true, volume: 95, muted: false });
		};
		report(false);
		const remote = await ask(OWNER, { name: "overlay" });
		assert.match(remote, /Playing, volume 95%/);
		assert.match(remote, /overlay:volume-85-down.*overlay:volume-100-up/);
		assert.match(await press(OWNER, `overlay:pause:${overlay}`), /"type":7.*Paused, volume 95%.*overlay:play/);
		assert.match(await press(HELPER, `overlay:volume-100-up:${overlay}`), /volume 100%/);
		assert.equal(sent.length, 2);
		assert.match(sent[0], /pause/);
		await q("INSERT INTO mod_queue(broadcaster_id,clip_id) VALUES('creator','NewOne')").catch(() => q("INSERT INTO \"modQueue\"(broadcaster_id,clip_id) VALUES('creator','NewOne')"));
		assert.match(await press(OWNER, `overlay:clear:${overlay}`), /Removed 1 waiting clips/);
		assert.match(await press(OWNER, `overlay:pause:${rivalOverlay}`), /may not do this/);
		assert.match(await press(STRANGER, `overlay:pause:${overlay}`), /Link your Clipify account first/);
		assert.match(await press(OWNER, "overlay:pause:nonsense"), /no longer exists/);
		assert.equal(sent.length, 2);
		await q("UPDATE users SET plan='free' WHERE id='creator'");
		assert.match(await press(OWNER, `overlay:pause:${overlay}`), /needs Clipify Pro/);
		assert.match(await press(HELPER, `overlay:pause:${overlay}`), /may not do this/);
		assert.equal(sent.length, 2);
		await q("UPDATE users SET plan='pro' WHERE id='creator'");

		// Clips go to the person's own playlists, once.
		const save = (slug: string) => ask(OWNER, { type: 3, name: "Save to playlist", target_id: "1", resolved: { messages: { "1": { content: `look https://clips.twitch.tv/${slug}` } } } });
		assert.match(await save("NewOne"), /have no playlist yet/);
		const [playlist, rivalPlaylist] = [randomUUID(), randomUUID()];
		await q("INSERT INTO playlists(id,owner_id,name) VALUES($1,'creator','Best'),($2,'rival','Theirs')", [playlist, rivalPlaylist]);
		const offered = await save("NewOne");
		assert.match(offered, /playlist:NewOne.*Best/);
		assert.doesNotMatch(offered, /Theirs/);
		assert.match(await press(OWNER, "playlist:NewOne", playlist), /Saved to \*\*Best\*\*/);
		assert.match(await press(OWNER, "playlist:NewOne", playlist), /already in \*\*Best\*\*/);
		assert.match(await press(OWNER, "playlist:NewOne", rivalPlaylist), /no longer exists/);
		assert.equal((await q('SELECT 1 FROM "playlistClips"').catch(() => q("SELECT 1 FROM playlist_clips"))).length, 1);

		// Waiting posts are announced once to people who may approve them.
		const [automation, connection, chat, tiktok, run] = Array.from({ length: 5 }, () => randomUUID());
		await q("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,'creator',true,'{}')", [automation]);
		await q("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name) VALUES($1,'creator','discord','800000000000000001','Server')", [connection]);
		await q("INSERT INTO autopost_destinations(id,automation_id,provider,mode,connection_id,target,target_name) VALUES($1,$3,'discord','approve',$4,'700000000000000001','#clips'),($2,$3,'tiktok','approve',$4,'','')", [chat, tiktok, automation, connection]);
		await q("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status) VALUES($1,$2,'creator',now()-interval '2 hours',now()-interval '1 hour',now(),'done')", [run, automation]);
		assert.match(await ask(OWNER, { name: "posts" }), /No clips are waiting/);
		assert.equal(await announceWaitingPosts(), 0);
		const add = async (destination: string, id: string, rank: number) => (await q("INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,rank,title,caption,status) VALUES($1,$2,'creator',$3,$3,$4,$3,'Text','awaiting_approval') RETURNING id", [run, destination, id, rank]))[0].id as string;
		const first = await add(chat, "first", 1);
		const second = await add(chat, "second", 2);
		const third = await add(tiktok, "third", 3);
		outage = true;
		assert.equal(await announceWaitingPosts(), 0);
		outage = false;
		assert.deepEqual((await Promise.all([announceWaitingPosts(), announceWaitingPosts()])).sort(), [0, 1], "two servers send one message");
		assert.deepEqual(
			messages.map(({ to }) => to),
			[OWNER],
		);
		assert.match(messages[0].body, /3 posts waiting.*messages:off/);
		assert.match(messages[0].body, /first.*second.*third/, "best clip first");
		assert.doesNotMatch(messages[0].body, new RegExp(`post:approve:${third}`));
		assert.match(messages[0].body, /Review on Clipify/);
		const status = async (id: string) => (await q("SELECT status FROM autopost_posts WHERE id=$1", [id]))[0].status;
		assert.match(await press(HELPER, `post:approve:${first}`), /may not do this/);
		assert.equal(await status(first), "awaiting_approval");
		assert.match(await press(OWNER, `post:approve:${first}`), /"type":7.*Approved: \*\*first\*\* goes to Discord.*2 posts waiting/);
		assert.equal(await status(first), "queued");
		assert.match(await press(OWNER, `post:skip:${first}`), /already handled/);
		assert.equal(await status(first), "queued", "an approved post is not pulled back");
		assert.match(await press(HELPER, `post:skip:${first}`), /may not do this/);
		assert.match(await press(OWNER, `post:approve:${third}`), /who can see the TikTok/);
		assert.equal(await status(third), "awaiting_approval");
		assert.match(await press(OWNER, `post:skip:${second}`), /Skipped: \*\*second\*\*/);
		assert.match(await press(OWNER, `post:skip:${third}`), /Nothing else is waiting/);

		// Turning messages off is respected, and after disconnecting nothing works anymore.
		assert.match(await press(OWNER, "messages:off"), /\*\*off\*\*.*messages:on/);
		await add(chat, "fourth", 4);
		await q("DELETE FROM discord_approval_notices");
		assert.equal(await announceWaitingPosts(), 0);
		await unlinkDiscordPerson("actor");
		assert.match(await press(OWNER, `overlay:pause:${overlay}`), /Link your Clipify account first/);
		assert.equal((await linked()).length, 1);
		process.stdout.write(JSON.stringify({ ok: true }));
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
