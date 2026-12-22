import { randomUUID } from "node:crypto";
import { createMcpPostgresFixture } from "./postgres";

/** Drives the real stream and post queue against a database; rendering and publishing are replaced. */
const MINUTE = 60_000;
async function main() {
	const mode = process.argv[2];
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: "http://127.0.0.1", TWITCH_CLIENT_ID: "fixture-client", TWITCH_CLIENT_SECRET: "fixture-secret", DISABLE_BACKGROUND_JOBS: "true" });
	const { enqueueAutopostRuns, processAutopostPosts, processAutopostRuns } = await import("@/server/autopost/runs");
	const { dbPool } = await import("@/db/client");
	const q = (text: string, values: unknown[] = []) => fixture.pool.query(text, values).then((result) => result.rows);
	const [automation, connection, destination] = [randomUUID(), randomUUID(), randomUUID()];
	const start = Date.now() - 6 * 60 * MINUTE;
	const at = (minutes: number) => start + minutes * MINUTE;
	const iso = (minutes: number) => new Date(at(minutes)).toISOString();
	const clip = (id: string, minutes: number, views: number) => q(`INSERT INTO "twitchCache"(type,key,value) VALUES('clip',$1,$2)`, [`clip:queue:${id}`, JSON.stringify({ id, title: `Clip ${id}`, duration: 30, broadcaster_id: "queue", created_at: iso(minutes), url: `https://clips.twitch.tv/${id}`, creator_id: "1", creator_name: "viewer", view_count: views, thumbnail_url: "https://example.invalid/t.jpg" })]);
	const published: string[] = [];
	const render = async () => ({ bytes: new Uint8Array(1), mimeType: "video/mp4" as const });
	const publish = async (_target: unknown, post: { id: string; title: string }) => {
		published.push(post.title);
		return { status: "posted" as const, externalId: post.id, externalUrl: null };
	};
	const runs = () => q("SELECT stream_started_at,stream_ended_at,status,attempts,candidate_count FROM autopost_runs ORDER BY stream_started_at").then((rows) => rows.map((run) => ({ started: Math.round((run.stream_started_at.getTime() - start) / MINUTE), ended: Math.round((run.stream_ended_at.getTime() - start) / MINUTE), status: run.status, attempts: run.attempts, candidates: run.candidate_count })));
	const posts = () => q("SELECT clip_id,status,options->>'roleId' AS role,options->>'pingCaption' AS caption FROM autopost_posts ORDER BY rank").then((rows) => rows.map((post) => ({ clip: post.clip_id, status: post.status, pinged: Boolean(post.role) && post.caption === "true" })));
	const seedPosts = async (clips: string[]) => {
		const run = randomUUID();
		await q("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status) VALUES($1,$2,'queue',$3,$4,$4,'done')", [run, automation, new Date(at(0)), new Date(at(60))]);
		for (const [index, id] of clips.entries()) {
			await clip(id, 30, 10);
			await q("INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,clippers,rank,title,caption,status,scheduled_at) VALUES($1,$2,'queue',$3,$3,'[]',$4,$3,'','queued',now()-interval '1 second')", [run, destination, id, index + 1]);
		}
	};
	try {
		await q("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('queue','queue@example.invalid','queue','https://example.invalid/a.png','user','pro')");
		await q("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,'queue',true,$2)", [automation, JSON.stringify({ maxClipsPerStream: 3, templates: { discord: { roleId: "555555555555555555" } } })]);
		await q("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name) VALUES($1,'queue','discord','800000000000000001','Server')", [connection]);
		await q("INSERT INTO autopost_destinations(id,automation_id,provider,mode,connection_id,target,target_name) VALUES($1,$2,'discord','automatic',$3,'700000000000000001','#clips')", [destination, automation, connection]);
		let result: unknown;
		if (mode === "interrupted" || mode === "reconnected") {
			// Twitch reports the stream as over after an hour, but it goes on for two more hours.
			await clip("early", 30, 10);
			await clip("late", 150, 50);
			await enqueueAutopostRuns([{ creatorId: "queue", startedAt: iso(0), endedAt: iso(60) }], at(60));
			await processAutopostRuns({ now: new Date(at(96)) }, { liveStatus: async () => ({ state: "live" }) });
			const whileLive = { runs: await runs(), posts: await posts() };
			await enqueueAutopostRuns([{ creatorId: "queue", startedAt: mode === "reconnected" ? iso(62) : iso(0), endedAt: iso(180) }], at(180));
			await processAutopostRuns({ now: new Date(at(216)) }, { liveStatus: async () => ({ state: "offline", endedAt: at(180) }) });
			result = { whileLive, runs: await runs(), posts: await posts() };
		} else if (mode === "separate-streams") {
			await enqueueAutopostRuns([{ creatorId: "queue", startedAt: iso(0), endedAt: iso(60) }], at(60));
			await enqueueAutopostRuns([{ creatorId: "queue", startedAt: iso(180), endedAt: iso(240) }], at(240));
			result = (await runs()).map(({ started, ended }) => ({ started, ended }));
		} else if (mode === "unknown-status") {
			await clip("only", 30, 10);
			await enqueueAutopostRuns([{ creatorId: "queue", startedAt: iso(0), endedAt: iso(60) }], at(60));
			const unknown = { liveStatus: async () => ({ state: "unknown" as const }) };
			await processAutopostRuns({ now: new Date(at(96)) }, unknown);
			const waiting = (await runs())[0].status;
			await processAutopostRuns({ now: new Date(at(60 + 6 * 60 + 1)) }, unknown);
			result = { waiting, later: (await runs())[0].status, posts: await posts() };
		} else if (mode === "outcome-lost") {
			// The database rejects every write that records the first post; the others must still go out once.
			await seedPosts(["A", "B", "C"]);
			await q("CREATE FUNCTION reject_a() RETURNS trigger AS $$ BEGIN IF NEW.clip_id='A' AND NEW.status='posted' THEN RAISE EXCEPTION 'write failed'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql");
			await q("CREATE TRIGGER reject_a BEFORE UPDATE ON autopost_posts FOR EACH ROW EXECUTE FUNCTION reject_a()");
			await processAutopostPosts({}, { render, publish });
			result = { published, posts: (await posts()).map(({ clip, status }) => ({ clip, status })) };
		} else if (mode === "claim-lost") {
			// The first upload takes so long that another worker takes over the rest of the batch.
			await seedPosts(["A", "B"]);
			await processAutopostPosts(
				{},
				{
					render,
					publish: async (target, post) => {
						await q("UPDATE autopost_posts SET claimed_by=gen_random_uuid() WHERE clip_id='B'");
						return publish(target, post);
					},
				},
			);
			result = { published, posts: (await posts()).map(({ clip, status }) => ({ clip, status })) };
		} else if (mode === "paused") {
			// A paused place keeps its posts; they go out once it is on again, and too old ones are given up.
			await seedPosts(["A", "B"]);
			await q("UPDATE autopost_posts SET scheduled_at=now()-interval '25 hours' WHERE clip_id='B'");
			await q("UPDATE autopost_destinations SET enabled=false");
			await processAutopostPosts({}, { render, publish });
			const paused = { published: [...published], posts: (await posts()).map(({ clip, status }) => ({ clip, status })) };
			await q("UPDATE autopost_destinations SET enabled=true");
			await processAutopostPosts({}, { render, publish });
			result = { paused, published };
		} else if (mode === "interrupted-send") {
			// The server stopped after handing over the first video, and before rendering the second one.
			await seedPosts(["A", "B"]);
			await q("UPDATE autopost_posts SET status='claimed',claimed_by=gen_random_uuid(),claim_expires_at=now()-interval '1 second',last_error=CASE WHEN clip_id='A' THEN 'interrupted' END");
			await processAutopostPosts({}, { render, publish: async (target, post, video) => (await video(), publish(target, post)) });
			result = { published, posts: (await posts()).map(({ clip, status }) => ({ clip, status })) };
		} else if (mode === "health") {
			const { db } = await import("@/db/client");
			const { getAutopostHealth, measureAutopostRender } = await import("@/server/autopost/health");
			const empty = await getAutopostHealth(db);
			await seedPosts(["DUE", "LATER", "WORKING", "STALLED", "APPROVE", "POSTED", "OLD", "FAILED", "DISMISSED"]);
			const set = (id: string, values: string) => q(`UPDATE autopost_posts SET ${values} WHERE clip_id=$1`, [id]);
			await set("DUE", "scheduled_at=now()-interval '10 minutes'");
			await set("LATER", "scheduled_at=now()+interval '1 hour'");
			await set("WORKING", "status='claimed',claim_expires_at=now()+interval '5 minutes'");
			await set("STALLED", "status='claimed',claim_expires_at=now()-interval '5 minutes'");
			await set("APPROVE", "status='awaiting_approval'");
			await set("POSTED", "status='posted',scheduled_at=now()-interval '90 seconds',posted_at=now()-interval '30 seconds'");
			await set("OLD", "status='posted',posted_at=now()-interval '3 days'");
			await set("FAILED", "status='failed',last_error='clip_unavailable',updated_at=now()");
			await set("DISMISSED", "status='dismissed'");
			await measureAutopostRender(async () => "ok");
			await measureAutopostRender(async () => Promise.reject(new Error("render"))).catch(() => undefined);
			const health = await getAutopostHealth(db);
			await q("UPDATE autopost_destinations SET enabled=false");
			const paused = await getAutopostHealth(db);
			result = { empty: { queue: empty.queue, posts: empty.posts }, health: { ...health, queue: { ...health.queue, oldestWaitSeconds: Math.round(health.queue.oldestWaitSeconds / 60) }, renders: { started: health.renders.started, succeeded: health.renders.succeeded, failed: health.renders.failed, active: health.renders.active } }, paused: paused.queue };
		} else if (mode === "priority") {
			// "queue" is Pro, "free" is not. A Free post that waited longer than the head start still goes first.
			await q("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('free','free@example.invalid','free','https://example.invalid/a.png','user','free')");
			await seedPosts(["PRO", "FREE", "FREE-OLD"]);
			await q(`INSERT INTO "twitchCache"(type,key,value) SELECT type,replace(key,':queue:',':free:'),replace(value,'"broadcaster_id":"queue"','"broadcaster_id":"free"') FROM "twitchCache" WHERE key LIKE 'clip:queue:FREE%'`);
			await q("UPDATE autopost_posts SET creator_id='free' WHERE clip_id LIKE 'FREE%'");
			await q("UPDATE autopost_posts SET scheduled_at=now()-CASE clip_id WHEN 'PRO' THEN interval '1 minute' WHEN 'FREE' THEN interval '30 minutes' ELSE interval '2 hours' END");
			for (let turn = 0; turn < 3; turn++) await processAutopostPosts({ batchSize: 1 }, { render, publish });
			result = published;
		} else if (mode === "busy") {
			await seedPosts(Array.from({ length: 153 }, (_, index) => `B${index}`));
			const busy: unknown[] = [];
			while (await processAutopostPosts({}, { render: async (input) => (busy.push(input.busy), render()), publish: async (target, post, video) => (await video(), publish(target, post)) }));
			result = { first: busy[0], last: busy.at(-1), published: published.length };
		} else if (mode === "suspended") {
			await q("INSERT INTO auth.organization(id,name,slug,created_at) VALUES('queue-org','Queue','queue',now())");
			await q("INSERT INTO creator_accounts(creator_id,organization_id,status) VALUES('queue','queue-org','suspended')");
			await seedPosts(["A"]);
			const queued = await enqueueAutopostRuns([{ creatorId: "queue", startedAt: iso(200), endedAt: iso(260) }], at(260));
			await processAutopostPosts({}, { render, publish });
			result = { queued, published };
		} else if (mode === "late") {
			// A post that waited for hours still goes out, but pings nobody.
			await seedPosts(["A", "B"]);
			await q(`UPDATE autopost_posts SET options='{"roleId":"555555555555555555","pingCaption":true}'`);
			await q("UPDATE autopost_posts SET scheduled_at=now()-interval '7 hours' WHERE clip_id='A'");
			const roles: Record<string, unknown> = {};
			await processAutopostPosts({}, { render, publish: async (target, post) => ((roles[post.title] = post.options.pingCaption ? post.options.roleId : null), publish(target, post)) });
			result = roles;
		} else if (mode === "live-poll") {
			// The run is stored together with the live state, and a failing queue must not break the shared poll.
			const { recordLiveObservation } = await import("@/server/clip-crawler/live-signals");
			const known = new Set(["queue"]);
			const live = new Map([["queue", { startedAt: iso(0) }]]);
			await recordLiveObservation({ live, known }, at(10));
			await recordLiveObservation({ live: new Map(), known }, at(60));
			const stored = (await runs()).length;
			await q("ALTER TABLE autopost_runs RENAME TO autopost_runs_gone");
			await recordLiveObservation({ live: new Map([["queue", { startedAt: iso(200) }]]), known }, at(210));
			const next = await recordLiveObservation({ live: new Map(), known }, at(260));
			const [state] = await q(`SELECT value FROM "twitchCache" WHERE type='user'`);
			result = { stored, endedAfterFailure: next.wentOffline, saved: Object.keys(JSON.parse(state.value).endedAt) };
		} else throw new Error(`Unknown mode: ${mode}`);
		process.stdout.write(JSON.stringify(result) + "\n");
	} finally {
		await dbPool.end();
		await fixture.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
