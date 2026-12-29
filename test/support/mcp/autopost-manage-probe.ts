import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createMcpPostgresFixture } from "./postgres";

/** Runs the Automations page's own operations against a database. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: "http://127.0.0.1", BETTER_AUTH_SECRET: "isolated-autopost-auth-secret-32-characters", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true", YOUTUBE_CLIENT_ID: "id", YOUTUBE_CLIENT_SECRET: "secret", DISCORD_CLIENT_ID: "id", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot" });
	const { auth } = await import("@/auth/config");
	const { dbPool } = await import("@/db/client");
	const { approveAutopostPost, readAutopostOverview, saveAutopostDestination, updateAutopostPosts } = await import("@/server/autopost/manage");
	const q = (text: string, values: unknown[] = []) => fixture.pool.query(text, values).then((result) => result.rows);
	const previousFetch = globalThis.fetch;
	try {
		await q("INSERT INTO auth.\"user\"(id,name,email,email_verified) VALUES('actor','Fixture','actor@example.invalid',true)");
		await q("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('creator','actor@example.invalid','Fixture','','user','free')");
		await q("INSERT INTO auth.organization(id,name,slug,created_at) VALUES('creator-org','Fixture','fixture',now())");
		await q("INSERT INTO creator_accounts(creator_id,organization_id,status) VALUES('creator','creator-org','active')");
		await q("INSERT INTO auth.member(id,organization_id,user_id,role,created_at) VALUES('member','creator-org','actor','owner',now())");
		const session = await (await auth.$context).internalAdapter.createSession("actor", false, { activeOrganizationId: "creator-org" }, true);
		assert(session);
		const principal = { kind: "session" as const, authUserId: "actor", sessionId: session.id, authenticatedAt: session.createdAt, organizationId: "creator-org" };
		const [automation, connection, discord, youtube, run, channel] = Array.from({ length: 6 }, () => randomUUID());
		await q("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,'creator',true,'{}')", [automation]);
		await q("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name) VALUES($1,'creator','discord','800000000000000001','Server')", [connection]);
		await q("INSERT INTO runner_provider_connections(id,owner_id,provider,channel_id,channel_name,encrypted_tokens) VALUES($1,'creator','youtube','UC1','Channel','unused')", [channel]);
		await q("INSERT INTO autopost_destinations(id,automation_id,provider,mode,connection_id,runner_connection_id,target,target_name,created_at) VALUES($1,$2,'discord','approve',$3,NULL,'700000000000000001','#clips',now()-interval '1 day'),($4,$2,'youtube','approve',NULL,$5,NULL,NULL,now())", [discord, automation, connection, youtube, channel]);
		await q("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status) VALUES($1,$2,'creator',now()-interval '2 hours',now()-interval '1 hour',now(),'done')", [run, automation]);
		const add = async (destination: string, clip: string, status: string, rank: number, externalId: string | null = null) => (await q("INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,clippers,rank,title,caption,status,external_id) VALUES($1,$2,'creator',$3,$3,'[]',$4,$3,'',$5,$6) RETURNING id", [run, destination, clip, rank, status, externalId]))[0].id as string;
		const post = async (id: string) => (await q("SELECT status,title,caption,external_id FROM autopost_posts WHERE id=$1", [id]))[0];
		const overview = async () => {
			const result = await readAutopostOverview(principal, "creator", fixture.db);
			assert(result.success);
			return result;
		};

		// Free posts to the oldest place only, and the page says so.
		const queued = await add(discord, "queued", "queued", 1);
		const first = await overview();
		assert.equal(first.canEdit, true);
		assert.deepEqual(Object.fromEntries(first.destinations.map((row) => [row.provider, row.needsPro])), { discord: false, youtube: true });
		assert.equal(first.posts.find((row) => row.id === queued)?.onHold, false);

		// Paused: the queued post is on hold and nothing can be approved.
		const waiting = await add(discord, "waiting", "awaiting_approval", 2);
		await q("UPDATE autopost_destinations SET enabled=false WHERE id=$1", [discord]);
		assert.equal((await overview()).posts.find((row) => row.id === queued)?.onHold, true);
		const approve = (id: string, text: { title?: string; caption: string }) => approveAutopostPost(principal, { ownerId: "creator", id, ...text }, fixture.db);
		const refused = await approve(waiting, { caption: "" });
		assert(!refused.success && refused.code === "CONFLICT");
		await q("UPDATE autopost_destinations SET enabled=true WHERE id=$1", [discord]);
		assert((await approve(waiting, { title: "My title", caption: "Text" })).success);
		assert.deepEqual(await post(waiting), { status: "queued", title: "My title", caption: "Text", external_id: null });
		const again = await approve(waiting, { caption: "" });
		assert(!again.success && again.code === "CONFLICT");

		// YouTube refuses an empty title and long descriptions, so Clipify handles both before queueing.
		const short = await add(youtube, "short", "awaiting_approval", 1);
		const long = await approve(short, { caption: "ü".repeat(2600) });
		assert(!long.success && long.code === "INVALID_INPUT");
		assert((await approve(short, { title: "<>", caption: "a <b>" })).success);
		assert.deepEqual(await post(short), { status: "queued", title: "short", caption: "a b", external_id: null });

		// A video the platform already has is looked up again, everything else is sent again.
		const sent = await add(youtube, "sent", "failed", 2, "platform-id");
		const unsent = await add(youtube, "unsent", "failed", 3);
		assert((await updateAutopostPosts(principal, { ownerId: "creator", ids: [sent, unsent], action: "retry" }, fixture.db)).success);
		assert.deepEqual([(await post(sent)).status, (await post(sent)).external_id, (await post(unsent)).status], ["processing", "platform-id", "queued"]);
		const nothing = await updateAutopostPosts(principal, { ownerId: "creator", ids: [sent], action: "retry" }, fixture.db);
		assert(!nothing.success && nothing.code === "CONFLICT");

		// Pausing works while Discord is down; turning on a place Clipify cannot post in does not.
		let answer = () => Response.json({ message: "down" }, { status: 400 });
		globalThis.fetch = (async () => answer()) as typeof fetch;
		const save = (enabled: boolean) => saveAutopostDestination(principal, { ownerId: "creator", provider: "discord", connectionId: connection, mode: "approve", target: "700000000000000001", privacy: "private", enabled }, fixture.db);
		const down = await save(true);
		assert(!down.success && down.code === "PROVIDER_UNAVAILABLE", JSON.stringify(down));
		const paused = await save(false);
		assert(paused.success, JSON.stringify(paused));
		assert.deepEqual((await q("SELECT enabled,target_name FROM autopost_destinations WHERE id=$1", [discord]))[0], { enabled: false, target_name: "#clips" });
		answer = () => Response.json([]);
		const gone = await save(true);
		assert(!gone.success, JSON.stringify(gone));

		// Production opens TikTok only for admins until TikTok has approved Clipify.
		Object.assign(process.env, { APP_ENV: "production", TIKTOK_CLIENT_KEY: "key", TIKTOK_CLIENT_SECRET: "secret" });
		const { admitAutopostAccount } = await import("@/auth/autopost-providers");
		const tiktok = async () => {
			const saved = await saveAutopostDestination(principal, { ownerId: "creator", provider: "tiktok", connectionId: randomUUID(), mode: "approve" }, fixture.db);
			const admitted = await admitAutopostAccount("tiktok", { action: "link-account", oauth: { profile: { autopost: { subject: "open-id", account: { externalId: "open-id", name: "Tok" } } } } }, { link: { userId: "actor" }, autopostConnectionIntent: "intent" });
			return { listed: (await overview()).available.tiktok, saved: "error" in saved && saved.error, admitted: "account" in admitted };
		};
		assert.deepEqual(await tiktok(), { listed: false, saved: "This platform is not available yet.", admitted: false });
		await q("INSERT INTO creator_identity_links(creator_id,auth_user_id,source) VALUES('creator','actor','twitch_onboarding')");
		assert.equal((await tiktok()).listed, false);
		await q("UPDATE users SET role='admin' WHERE id='creator'");
		assert.deepEqual(await tiktok(), { listed: true, saved: "Connect the account first.", admitted: true });
		await q("UPDATE users SET role='user' WHERE id='creator'");
		process.env.APP_ENV = "test";

		// A member who may only look cannot change anything.
		await q("UPDATE auth.member SET role='viewer' WHERE id='member'");
		const denied = await updateAutopostPosts(principal, { ownerId: "creator", ids: [queued], action: "dismiss" }, fixture.db).then(
			(result) => (result.success ? "changed" : "refused"),
			() => "refused",
		);
		assert.equal(denied, "refused");
		assert.equal((await post(queued)).status, "queued");
		process.stdout.write(JSON.stringify({ ok: true }) + "\n");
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
