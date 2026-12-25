import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createMcpPostgresFixture } from "./postgres";

/** One upload hit the shared YouTube quota; the next creator's upload must wait for the same reset. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: "http://127.0.0.1", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true" });
	const previousFetch = globalThis.fetch;
	let requests = 0;
	globalThis.fetch = (async () => {
		requests++;
		throw new Error("No provider request expected");
	}) as unknown as typeof fetch;
	const { processAutopostPosts } = await import("@/server/autopost/runs");
	const { dbPool } = await import("@/db/client");
	try {
		const [automation, connection, destination, run] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
		const reset = new Date(Date.now() + 3 * 3600_000);
		await fixture.pool.query("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('quota','quota@example.invalid','quota','https://example.invalid/a.png','user','pro')");
		await fixture.pool.query("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,'quota',true,'{}')", [automation]);
		await fixture.pool.query("INSERT INTO runner_provider_connections(id,owner_id,provider,channel_id,channel_name,encrypted_tokens) VALUES($1,'quota','youtube','channel','Channel','unused')", [connection]);
		await fixture.pool.query("INSERT INTO autopost_destinations(id,automation_id,provider,mode,runner_connection_id) VALUES($1,$2,'youtube','automatic',$3)", [destination, automation, connection]);
		await fixture.pool.query("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status) VALUES($1,$2,'quota',now()-interval '2 hours',now()-interval '1 hour',now(),'done')", [run, automation]);
		const post = "INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,clippers,rank,title,caption,status,last_error,scheduled_at) VALUES($1,$2,'quota',$3,$3,'[]',$4,$3,'','queued',$5,$6)";
		await fixture.pool.query(post, [run, destination, "paused", 1, "youtube_quota", reset]);
		await fixture.pool.query(post, [run, destination, "waiting", 2, null, new Date(Date.now() - 1000)]);
		const read = async () => (await fixture.pool.query("SELECT status,attempts,last_error,scheduled_at FROM autopost_posts WHERE clip_id='waiting'")).rows[0];

		await processAutopostPosts();
		const paused = await read();
		assert.equal(paused.scheduled_at.getTime(), reset.getTime());
		assert.equal(requests, 0);

		// After the reset nothing is held back: the upload is attempted again.
		await fixture.pool.query("UPDATE autopost_posts SET scheduled_at=now()-interval '1 second'");
		await processAutopostPosts();
		const resumed = await read();
		process.stdout.write(JSON.stringify({ paused: { status: paused.status, attempts: paused.attempts, error: paused.last_error }, resumed: { status: resumed.status, attempts: resumed.attempts, error: resumed.last_error } }) + "\n");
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
