import { readConfig } from "./config";
import { runWorker } from "./worker";

const stop = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => stop.abort());

try {
	const config = readConfig(process.env);
	console.log(`Clipify render worker ${config.name}: ${config.capacity} clips at the same time on ${config.cores} cores, connecting to ${config.url}`);
	await runWorker(config, stop.signal);
	process.exit(0);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
}
