import { randomUUID } from "node:crypto";
import { POLL_HOLD_MS, type RenderJob, type RenderPoll } from "./protocol";

/** A worker that has not reported for this long is gone, and its clips go back to Clipify. */
const WORKER_LOST_MS = 60_000;
/** A free worker takes a clip at once; after this the clip is rendered here. */
const PICKUP_MS = 10_000;
/** Between handing out a job and the next report of the worker the job is not listed there yet. */
const HANDOVER_MS = 30_000;
const CHECK_INTERVAL_MS = 5_000;

type Worker = { name: string; capacity: number; seenAt: number; active: Set<string> };
type Pending = { job: RenderJob; worker: string | null; assignedAt: number; resolve: (bytes: Uint8Array<ArrayBuffer>) => void; reject: (error: Error) => void };
type Waiter = { worker: string; give: (job: RenderJob | null) => void };
type State = { workers: Map<string, Worker>; jobs: Map<string, Pending>; waiters: Waiter[]; succeeded: number; failed: number };

declare global {
	var __renderWorkerState: State | undefined;
}

/** Shared by the scheduler and the route handlers, which Next.js bundles separately. */
const state = (): State => (globalThis.__renderWorkerState ??= { workers: new Map(), jobs: new Map(), waiters: [], succeeded: 0, failed: 0 });

function connectedWorkers(now = Date.now()) {
	const { workers } = state();
	for (const [id, worker] of workers) if (now - worker.seenAt > WORKER_LOST_MS) workers.delete(id);
	return [...workers.values()];
}

/** How many clips the connected workers render at the same time; 0 without a worker. */
export const renderWorkerCapacity = () => connectedWorkers().reduce((sum, worker) => sum + worker.capacity, 0);

export function getRenderWorkerHealth() {
	const workers = connectedWorkers();
	const { jobs, succeeded, failed } = state();
	return { connected: workers.length, capacity: workers.reduce((sum, worker) => sum + worker.capacity, 0), active: [...jobs.values()].filter((job) => job.worker).length, succeeded, failed };
}

function assign(pending: Pending, workerId: string) {
	pending.worker = workerId;
	pending.assignedAt = Date.now();
	state().workers.get(workerId)?.active.add(pending.job.id);
	return pending.job;
}

/** Answers with a job as soon as there is one, or with null when the worker is full or nothing came up. */
export async function pollRenderJob(poll: RenderPoll, signal: AbortSignal, holdMs = POLL_HOLD_MS): Promise<RenderJob | null> {
	const { workers, jobs, waiters } = state();
	const now = Date.now();
	const active = new Set(poll.active);
	// The answer with a job may have been lost on its way, so a job the worker does not know is given back.
	for (const pending of jobs.values()) if (pending.worker === poll.worker && !active.has(pending.job.id) && now - pending.assignedAt > HANDOVER_MS) pending.reject(new Error("worker_lost"));
	workers.set(poll.worker, { name: poll.name, capacity: poll.capacity, seenAt: now, active });
	if (active.size >= poll.capacity || signal.aborted) return null;
	const open = [...jobs.values()].find((pending) => !pending.worker);
	if (open) return assign(open, poll.worker);
	return new Promise((resolve) => {
		const give = (job: RenderJob | null) => {
			clearTimeout(timer);
			signal.removeEventListener("abort", stop);
			const index = waiters.indexOf(waiter);
			if (index >= 0) waiters.splice(index, 1);
			const worker = workers.get(poll.worker);
			if (worker) worker.seenAt = Date.now();
			resolve(job);
		};
		const stop = () => give(null);
		const waiter: Waiter = { worker: poll.worker, give };
		const timer = setTimeout(stop, holdMs);
		signal.addEventListener("abort", stop, { once: true });
		waiters.push(waiter);
	});
}

/** Hands a clip to a worker. Rejects when none takes it, it gets lost or the worker reports a failure. */
export function renderOnWorker(input: Omit<RenderJob, "id">, signal: AbortSignal, limits: { pickupMs?: number; checkMs?: number } = {}): Promise<Uint8Array<ArrayBuffer>> {
	const current = state();
	const job: RenderJob = { ...input, id: randomUUID() };
	return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
		const started = Date.now();
		const finish = () => {
			clearInterval(timer);
			signal.removeEventListener("abort", abort);
			current.jobs.delete(job.id);
			if (pending.worker) current.workers.get(pending.worker)?.active.delete(job.id);
		};
		const fail = (error: Error) => {
			finish();
			if (pending.worker) current.failed++;
			reject(error);
		};
		const abort = () => fail(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
		const pending: Pending = {
			job,
			worker: null,
			assignedAt: 0,
			reject: fail,
			resolve: (bytes) => {
				finish();
				current.succeeded++;
				resolve(bytes);
			},
		};
		const timer = setInterval(() => {
			const now = Date.now();
			if (!pending.worker) {
				if (now - started >= (limits.pickupMs ?? PICKUP_MS)) fail(new Error("no_worker"));
				return;
			}
			const worker = current.workers.get(pending.worker);
			if (!worker || now - worker.seenAt > WORKER_LOST_MS) fail(new Error("worker_lost"));
			// Download, up to three passes for a size limit and the upload come on top of one render.
			else if (now - pending.assignedAt > job.timeoutMs + 60_000) fail(new Error("worker_timeout"));
		}, limits.checkMs ?? CHECK_INTERVAL_MS);
		if (signal.aborted) return abort();
		signal.addEventListener("abort", abort, { once: true });
		current.jobs.set(job.id, pending);
		const waiter = current.waiters[0];
		if (waiter) waiter.give(assign(pending, waiter.worker));
	});
}

/** Whether this job is still wanted from this worker. A late delivery finds the clip already rendered elsewhere. */
export const expectsRender = (id: string, worker: string) => state().jobs.get(id)?.worker === worker;

export function completeRender(id: string, worker: string, result: Uint8Array<ArrayBuffer> | Error) {
	const pending = state().jobs.get(id);
	if (!pending || pending.worker !== worker) return false;
	if (result instanceof Error) pending.reject(result);
	else pending.resolve(result);
	return true;
}
