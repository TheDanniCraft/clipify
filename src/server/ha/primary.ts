import { dbPool } from "@/db/client";

/** How long a primary answer is reused, so a burst of scheduler ticks asks PostgreSQL once. */
const PRIMARY_CACHE_MS = 2_000;
/** Longest wait for the local database; a slow answer is treated as "not primary". */
const PRIMARY_TIMEOUT_MS = 2_000;

type PrimaryState = { value: boolean; checkedAt: number } | { pending: Promise<boolean>; checkedAt: number };

declare global {
	var __haPrimaryState: PrimaryState | undefined;
	var __haBackgroundJobsPaused: boolean | undefined;
}

/**
 * Ask the local PostgreSQL whether it accepts writes. Only the Patroni primary is not in recovery.
 * Unreachable, slow or unexpected answers count as "not primary" so a node never acts on a guess.
 */
export async function checkLocalDatabasePrimary(timeoutMs = PRIMARY_TIMEOUT_MS): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), timeoutMs);
		timer.unref?.();
	});
	try {
		const answer = dbPool.query<{ in_recovery: boolean }>("SELECT pg_is_in_recovery() AS in_recovery");
		// A late answer after the timeout must not surface as an unhandled rejection.
		answer.catch(() => undefined);
		const result = await Promise.race([answer, timeout]);
		return result?.rows[0]?.in_recovery === false;
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

/** Cached primary check shared by every background job tick in this process. */
export async function isLocalDatabasePrimary(now = Date.now()): Promise<boolean> {
	const state = globalThis.__haPrimaryState;
	if (state && now - state.checkedAt < PRIMARY_CACHE_MS) return "pending" in state ? state.pending : state.value;
	const pending = checkLocalDatabasePrimary();
	globalThis.__haPrimaryState = { pending, checkedAt: now };
	const value = await pending;
	if (globalThis.__haPrimaryState?.checkedAt === now) globalThis.__haPrimaryState = { value, checkedAt: now };
	return value;
}

/**
 * Background jobs run only next to the writable database. The decision is made on every tick,
 * so after a Patroni switchover the new primary starts working and the old one stops by itself.
 * DISABLE_BACKGROUND_JOBS stays an operator override.
 */
export async function shouldRunBackgroundJob(component: string): Promise<boolean> {
	if (process.env.DISABLE_BACKGROUND_JOBS === "true") return false;
	const primary = await isLocalDatabasePrimary();
	const paused = !primary;
	if (paused && globalThis.__haBackgroundJobsPaused !== true) {
		console.warn("[ha] background_jobs_paused", { component, reason: "local database is not the writable primary" });
	} else if (!paused && globalThis.__haBackgroundJobsPaused === true) {
		console.info("[ha] background_jobs_resumed", { component });
	}
	globalThis.__haBackgroundJobsPaused = paused;
	return primary;
}

export function resetPrimaryStateForTests() {
	globalThis.__haPrimaryState = undefined;
}
