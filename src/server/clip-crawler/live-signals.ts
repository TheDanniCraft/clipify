import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { dbPool, schema } from "@/db/client";
import type { LiveStatus } from "./cadence";
import { captureUnexpectedError } from "@lib/sentryServer";

export type LiveStream = { startedAt?: string; gameId?: string };
export type CrawlLiveState = { updatedAt: string; live: Record<string, LiveStream>; endedAt: Record<string, string> };
/** One observation of the shared live poll: who is live, and whose status the poll actually learned. */
export type EndedStream = { creatorId: string; startedAt?: string; endedAt: string };
export type LiveObservation = { live: Map<string, LiveStream>; known: Set<string> };

export const CRAWL_LIVE_STATE_KEY = "crawl:live-state";
/** Older observations cannot be trusted to say a creator is offline. */
export const LIVE_STATE_MAX_AGE_MS = 5 * 60_000;
const ENDED_RETENTION_MS = 2 * 60 * 60_000;
/** Matches the first post-stream rescan in cadence.ts. */
const OFFLINE_RESCAN_DELAY = "10 minutes";
const MEMO_MS = 15_000;
/** Twitch ends broadcasts after 48 hours. */
const MAX_STREAM_MS = 48 * 60 * 60_000;

/** Pure transition: carries unknown creators forward and remembers recent stream ends. */
export function nextLiveState(previous: CrawlLiveState | null, observed: LiveObservation, now: number) {
	const live: Record<string, LiveStream> = {};
	const endedAt: Record<string, string> = {};
	const wentLive: string[] = [];
	const wentOffline: string[] = [];
	const ended: EndedStream[] = [];
	for (const [id, ended] of Object.entries(previous?.endedAt ?? {})) {
		if (now - Date.parse(ended) < ENDED_RETENTION_MS) endedAt[id] = ended;
	}
	for (const [id, stream] of Object.entries(previous?.live ?? {})) {
		if (observed.known.has(id) && !observed.live.has(id)) {
			wentOffline.push(id);
			endedAt[id] = new Date(now).toISOString();
			ended.push({ creatorId: id, startedAt: stream.startedAt, endedAt: endedAt[id] });
		} else if (!observed.known.has(id)) live[id] = stream;
	}
	for (const [id, stream] of observed.live) {
		if (!previous?.live[id]) wentLive.push(id);
		// A reconnect between two polls gets a new start from Twitch but is still the same stream to its viewers.
		const earlier = previous?.live[id]?.startedAt;
		live[id] = earlier && stream.startedAt && Date.parse(earlier) < Date.parse(stream.startedAt) && Date.parse(stream.startedAt) - Date.parse(earlier) < MAX_STREAM_MS ? { ...stream, startedAt: earlier } : stream;
		delete endedAt[id];
	}
	return { state: { updatedAt: new Date(now).toISOString(), live, endedAt } satisfies CrawlLiveState, wentLive, wentOffline, ended };
}

export function liveStatusFor(state: CrawlLiveState | null, creatorId: string, now: number): LiveStatus & { gameId?: string } {
	if (!state || !(now - Date.parse(state.updatedAt) <= LIVE_STATE_MAX_AGE_MS)) return { state: "unknown" };
	const stream = state.live[creatorId];
	if (stream) return { state: "live", gameId: stream.gameId };
	const ended = state.endedAt[creatorId];
	return ended ? { state: "offline", endedAt: Date.parse(ended) } : { state: "offline" };
}

async function readStoredLiveState(): Promise<CrawlLiveState | null> {
	const row = (await dbPool.query(`SELECT value FROM "twitchCache" WHERE type='user' AND key=$1`, [CRAWL_LIVE_STATE_KEY])).rows[0];
	if (!row) return null;
	try {
		const parsed = JSON.parse(row.value) as CrawlLiveState;
		return parsed && typeof parsed.updatedAt === "string" && parsed.live && parsed.endedAt ? parsed : null;
	} catch {
		return null;
	}
}

let memo: { at: number; state: Promise<CrawlLiveState | null> } | null = null;
/** Process-local read shared by all workers for a few seconds. */
export function readLiveState(now = Date.now()) {
	if (!memo || now - memo.at > MEMO_MS) memo = { at: now, state: readStoredLiveState().catch(() => null) };
	return memo.state;
}

/** Store the shared poll's result and pull recent scans forward for creators whose live status changed. */
export async function recordLiveObservation(observed: LiveObservation, now = Date.now()) {
	const client = await dbPool.connect();
	try {
		await client.query("BEGIN");
		await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [CRAWL_LIVE_STATE_KEY]);
		const row = (await client.query(`SELECT value FROM "twitchCache" WHERE type='user' AND key=$1`, [CRAWL_LIVE_STATE_KEY])).rows[0];
		let previous: CrawlLiveState | null = null;
		try {
			previous = row ? (JSON.parse(row.value) as CrawlLiveState) : null;
		} catch {
			previous = null;
		}
		const next = nextLiveState(previous, observed, now);
		await client.query(
			`INSERT INTO "twitchCache"(type,key,value,fetched_at,expires_at) VALUES('user',$1,$2,now(),NULL)
 ON CONFLICT(type,key) DO UPDATE SET value=excluded.value,fetched_at=excluded.fetched_at,expires_at=NULL`,
			[CRAWL_LIVE_STATE_KEY, JSON.stringify(next.state)],
		);
		if (next.wentLive.length) await client.query(`UPDATE clip_crawl_jobs SET next_run_at=now() WHERE kind='recent' AND creator_id=ANY($1::varchar[]) AND next_run_at>now() AND (lease_expires_at IS NULL OR lease_expires_at<=now())`, [next.wentLive]);
		if (next.wentOffline.length) await client.query(`UPDATE clip_crawl_jobs SET next_run_at=least(next_run_at, now()+$2::interval) WHERE kind='recent' AND creator_id=ANY($1::varchar[]) AND (lease_expires_at IS NULL OR lease_expires_at<=now())`, [next.wentOffline, OFFLINE_RESCAN_DELAY]);
		if (next.ended.length) {
			// Stored together with the live state: a restart in between would otherwise lose the ended stream.
			await client.query("SAVEPOINT autopost_runs");
			try {
				const { enqueueAutopostRuns } = await import("@/server/autopost/runs");
				await enqueueAutopostRuns(next.ended, now, drizzle(client, { schema }));
			} catch (error) {
				await client.query("ROLLBACK TO SAVEPOINT autopost_runs");
				captureUnexpectedError(error, "autopost", "enqueue-stream-runs");
			}
		}
		if (next.ended.length || next.wentLive.length) {
			await client.query("SAVEPOINT discord_follows");
			try {
				const { queueDiscordFollows } = await import("@/server/autopost/discord-follows");
				await queueDiscordFollows({ ended: next.ended, started: next.wentLive.map((creatorId) => ({ creatorId, ...next.state.live[creatorId] })) }, now, drizzle(client, { schema }));
			} catch (error) {
				await client.query("ROLLBACK TO SAVEPOINT discord_follows");
				captureUnexpectedError(error, "discord-bot", "queue-followed-streamers");
			}
		}
		await client.query("COMMIT");
		memo = { at: now, state: Promise.resolve(next.state) };
		return next;
	} catch (error) {
		await client.query("ROLLBACK").catch(() => undefined);
		throw error;
	} finally {
		client.release();
	}
}
