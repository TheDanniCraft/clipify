import "server-only";
import { randomUUID } from "node:crypto";
import { dbPool } from "@/db/client";

export type CrawlKind = "recent" | "backfill";
export type CrawlJob = {
	creator_id: string;
	kind: CrawlKind;
	requested_at: Date | null;
	request_marker: string | null;
	lease_id: string;
	failures: number;
	/** When the job became due; the claim leaves it unchanged. */
	next_run_at?: Date | string | null;
};
type Connection = { query: (statement: string, parameters?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> };
export const CRAWL_LEASE_MS = 120_000;

/** Seed every enabled account and repair either missing job without resetting existing work. */
export async function seedClipCrawlJobs(connection: Connection = dbPool, limit = 1000) {
	const result = await connection.query(
		`
		WITH creators AS (
			SELECT u.id FROM users u
			WHERE NOT u.disabled AND NOT u.onboarding_pending AND (
				NOT EXISTS (SELECT 1 FROM clip_crawl_jobs j WHERE j.creator_id=u.id AND j.kind='recent')
				OR NOT EXISTS (SELECT 1 FROM clip_crawl_jobs j WHERE j.creator_id=u.id AND j.kind='backfill')
			) ORDER BY u.id LIMIT $1
		)
		INSERT INTO clip_crawl_jobs(creator_id,kind,next_run_at)
		SELECT id,kind,now() FROM creators CROSS JOIN (VALUES ('recent'),('backfill')) kinds(kind)
		ON CONFLICT (creator_id,kind) DO NOTHING`,
		[Math.max(1, Math.min(10_000, Math.floor(limit)))],
	);
	return result.rowCount ?? 0;
}

/** Queues a recent scan and reopens finished history; unfinished history keeps its schedule. Call within the transaction that accepts the manual-refresh cooldown. */
export async function enqueueManualClipCrawl(creatorId: string, connection: Connection = dbPool) {
	await connection.query(
		`
		INSERT INTO clip_crawl_jobs(creator_id,kind,next_run_at,requested_at)
		VALUES ($1,'recent',now(),now()),($1,'backfill',now(),NULL)
		ON CONFLICT (creator_id,kind) DO UPDATE SET
			next_run_at=CASE WHEN excluded.kind='recent' OR clip_crawl_jobs.next_run_at IS NULL THEN now() ELSE clip_crawl_jobs.next_run_at END,
			requested_at=CASE WHEN excluded.kind='recent' OR clip_crawl_jobs.next_run_at IS NULL THEN now() ELSE clip_crawl_jobs.requested_at END`,
		[creatorId],
	);
}

/** A recent scan due later than this is pulled forward when someone watches the creator's clips. */
const DEMAND_HORIZON = "10 minutes";
const DEMAND_THROTTLE_MS = 60_000;
const demandSignals = new Map<string, number>();

/** Playback and imports read the cache only; their demand brings a dormant creator's next scan forward. */
export async function signalCrawlDemand(creatorId: string, now = Date.now(), connection: Connection = dbPool) {
	const last = demandSignals.get(creatorId);
	if (last !== undefined && now - last < DEMAND_THROTTLE_MS) return false;
	demandSignals.set(creatorId, now);
	if (demandSignals.size > 10_000) demandSignals.delete(demandSignals.keys().next().value as string);
	try {
		const result = await connection.query(
			`UPDATE clip_crawl_jobs SET next_run_at=now() WHERE creator_id=$1 AND kind='recent'
 AND next_run_at>now()+$2::interval AND (lease_expires_at IS NULL OR lease_expires_at<=now())`,
			[creatorId, DEMAND_HORIZON],
		);
		return (result.rowCount ?? 0) > 0;
	} catch {
		// Demand only speeds a scan up; the cadence still schedules it.
		return false;
	}
}

/** Atomic row-lock claim; alternate priority slots with ordinary oldest-due slots. */
export async function claimClipCrawlJob(options: { preferManual: boolean; creatorId?: string; kind?: CrawlJob["kind"] }, connection: Connection = dbPool): Promise<CrawlJob | null> {
	const result = await connection.query(
		`
		WITH priority AS (
 SELECT j.creator_id,j.kind FROM clip_crawl_jobs j JOIN users u ON u.id=j.creator_id
 WHERE $1 AND j.requested_at IS NOT NULL AND j.next_run_at<=now() AND NOT u.disabled
 AND (j.lease_expires_at IS NULL OR j.lease_expires_at<=now())
 AND ($2::varchar IS NULL OR j.creator_id=$2) AND ($5::varchar IS NULL OR j.kind=$5)
 ORDER BY j.next_run_at,j.creator_id,j.kind
 FOR UPDATE OF j SKIP LOCKED LIMIT 1
 ), ordinary AS (
 SELECT j.creator_id,j.kind FROM clip_crawl_jobs j JOIN users u ON u.id=j.creator_id
 WHERE NOT EXISTS(SELECT 1 FROM priority) AND j.next_run_at<=now() AND NOT u.disabled
 AND (j.lease_expires_at IS NULL OR j.lease_expires_at<=now())
 AND ($2::varchar IS NULL OR j.creator_id=$2) AND ($5::varchar IS NULL OR j.kind=$5)
 ORDER BY j.next_run_at,j.creator_id,j.kind
 FOR UPDATE OF j SKIP LOCKED LIMIT 1
 ), candidate AS (SELECT * FROM priority UNION ALL SELECT * FROM ordinary)

		UPDATE clip_crawl_jobs j SET lease_id=$3::uuid,
			lease_expires_at=now()+($4::integer * interval '1 millisecond'),attempts=j.attempts+1
		FROM candidate c WHERE j.creator_id=c.creator_id AND j.kind=c.kind RETURNING j.*, j.requested_at::text AS request_marker`,
		[options.preferManual, options.creatorId ?? null, randomUUID(), CRAWL_LEASE_MS, options.kind ?? null],
	);
	return (result.rows[0] as CrawlJob | undefined) ?? null;
}

export async function renewClipCrawlLease(job: CrawlJob, connection: Connection = dbPool) {
	const result = await connection.query(
		`UPDATE clip_crawl_jobs
		SET lease_expires_at=now()+($4::integer * interval '1 millisecond')
		WHERE creator_id=$1 AND kind=$2 AND lease_id=$3::uuid AND lease_expires_at>now()`,
		[job.creator_id, job.kind, job.lease_id, CRAWL_LEASE_MS],
	);
	return result.rowCount === 1;
}

/** Lease fencing also preserves a newer refresh request made during this job. */
export async function completeClipCrawlJob(job: CrawlJob, nextRunAt: Date | null, connection: Connection = dbPool, keepRequest = false) {
	const result = await connection.query(
		`UPDATE clip_crawl_jobs SET
		next_run_at=CASE WHEN requested_at IS NOT NULL AND requested_at IS DISTINCT FROM $4::timestamptz THEN now() ELSE $5::timestamptz END,
		requested_at=CASE WHEN requested_at IS NOT NULL AND requested_at IS DISTINCT FROM $4::timestamptz THEN requested_at WHEN $6::boolean THEN requested_at ELSE NULL END,
		lease_id=NULL,lease_expires_at=NULL,failures=0,last_error=NULL,last_completed_at=now()
		WHERE creator_id=$1 AND kind=$2 AND lease_id=$3::uuid AND lease_expires_at>now()`,
		[job.creator_id, job.kind, job.lease_id, job.request_marker, nextRunAt, keepRequest],
	);
	return result.rowCount === 1;
}

export async function retryClipCrawlJob(job: CrawlJob, error: string, nextRunAt: Date, connection: Connection = dbPool) {
	const result = await connection.query(
		`UPDATE clip_crawl_jobs SET
		next_run_at=$4::timestamptz,failures=failures+1,last_error=$5,lease_id=NULL,lease_expires_at=NULL
		WHERE creator_id=$1 AND kind=$2 AND lease_id=$3::uuid AND lease_expires_at>now()`,
		[job.creator_id, job.kind, job.lease_id, nextRunAt, error.slice(0, 500)],
	);
	return result.rowCount === 1;
}
