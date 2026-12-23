import { availableParallelism, hostname } from "node:os";
import type { WorkerConfig } from "./worker";

/** Reads the settings of the container and explains what is missing. */
export function readConfig(env: Record<string, string | undefined>, cores = availableParallelism()): WorkerConfig {
	const url = URL.canParse(env.CLIPIFY_URL ?? "") ? new URL(env.CLIPIFY_URL!) : null;
	if (!url) throw new Error("CLIPIFY_URL is missing, for example https://clipify.us");
	const local = ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"].includes(url.hostname);
	if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("CLIPIFY_URL must start with https://, the token would be readable on the way otherwise");
	if (!env.RENDER_WORKER_TOKEN) throw new Error("RENDER_WORKER_TOKEN is missing. Use the same value as in Clipify.");
	const capacity = Number(env.WORKER_CONCURRENCY ?? 2);
	if (!Number.isInteger(capacity) || capacity < 1 || capacity > 32) throw new Error("WORKER_CONCURRENCY must be a whole number from 1 to 32");
	return { url: url.origin, token: env.RENDER_WORKER_TOKEN, name: (env.WORKER_NAME || hostname()).slice(0, 100), capacity, cores };
}
