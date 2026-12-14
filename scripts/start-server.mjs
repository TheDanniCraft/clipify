// Starts the Next.js server and, when PAYLOADBAY_CRANE_TOKEN is set, a Payload Bay Crane next to it. Crane receives Stripe, Creem and Twitch webhooks through its outbound tunnel and delivers them to this server on loopback. Without a token only the server runs, so an image can ship Crane before it is used.
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_PAYLOADBAY_URL = "https://app.payloadbay.dev";
const CRANE_SETTINGS = ["PAYLOADBAY_CRANE_TARGET", "PAYLOADBAY_CRANE_RETRY_INTERVAL_MS", "PAYLOADBAY_CRANE_TIMEOUT_MS", "PAYLOADBAY_CRANE_MAX_BACKOFF_MS", "PAYLOADBAY_CRANE_GRACE_MS"];

/** The environment Crane runs with, or null when no Crane is configured. Crane gets only its own settings, none of the app's secrets. */
export function craneEnvironment(env = process.env) {
	const token = env.PAYLOADBAY_CRANE_TOKEN?.trim();
	if (!token) return null;
	const port = Number(env.PORT) || 3000;
	const crane = {
		PAYLOADBAY_URL: env.PAYLOADBAY_URL?.trim() || DEFAULT_PAYLOADBAY_URL,
		PAYLOADBAY_CRANE_TOKEN: token,
		// Payload Bay chooses the local URL per target, so Crane may only reach this server.
		PAYLOADBAY_CRANE_ALLOW: env.PAYLOADBAY_CRANE_ALLOW?.trim() || `http://127.0.0.1:${port},http://localhost:${port}`,
	};
	for (const key of CRANE_SETTINGS) if (env[key]) crane[key] = env[key];
	if (env.PATH) crane.PATH = env.PATH;
	return crane;
}

/** Delay before restarting Crane: doubles per quick exit, from one second up to a minute. */
export function restartDelay(quickExits) {
	return Math.min(60_000, 1000 * 2 ** Math.max(0, quickExits - 1));
}

function waitForPort(port, isStopping) {
	return new Promise((resolveReady) => {
		const attempt = () => {
			if (isStopping()) return resolveReady(false);
			const socket = connect({ host: "127.0.0.1", port });
			socket.once("connect", () => {
				socket.destroy();
				resolveReady(true);
			});
			socket.once("error", () => {
				socket.destroy();
				setTimeout(attempt, 500);
			});
		};
		attempt();
	});
}

function main() {
	const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
	const serverEntry = process.env.CLIPIFY_SERVER_ENTRY || resolve(root, "server.js");
	const craneBinary = process.env.PAYLOADBAY_CRANE_BIN || "crane";
	const crane = craneEnvironment();
	let stopping = false;
	let craneProcess = null;
	let quickExits = 0;

	const server = spawn(process.execPath, [serverEntry], { stdio: "inherit", env: process.env });

	const startCrane = () => {
		if (stopping) return;
		const startedAt = Date.now();
		craneProcess = spawn(craneBinary, [], { stdio: "inherit", env: crane });
		craneProcess.once("error", (error) => {
			// A missing binary is a broken image, so it is reported once and not retried.
			console.error(`Payload Bay Crane could not start: ${error.message}`);
			craneProcess = null;
		});
		craneProcess.once("exit", (code, signal) => {
			craneProcess = null;
			if (stopping) return;
			quickExits = Date.now() - startedAt < 60_000 ? quickExits + 1 : 1;
			const delay = restartDelay(quickExits);
			console.error(`Payload Bay Crane stopped (${signal ?? `code ${code}`}), restarting in ${delay / 1000}s`);
			setTimeout(startCrane, delay);
		});
	};

	if (crane) {
		// Deliveries need a running server: Payload Bay counts Crane as healthy as soon as its tunnel is open.
		waitForPort(Number(process.env.PORT) || 3000, () => stopping).then((ready) => ready && startCrane());
	}

	const stop = (signal) => {
		if (stopping) return;
		stopping = true;
		craneProcess?.kill(signal);
		server.kill(signal);
	};
	process.on("SIGTERM", () => stop("SIGTERM"));
	process.on("SIGINT", () => stop("SIGINT"));

	server.once("exit", (code, signal) => {
		stopping = true;
		const finish = () => process.exit(code ?? (signal ? 1 : 0));
		if (!craneProcess) return finish();
		craneProcess.once("exit", finish);
		craneProcess.kill("SIGTERM");
	});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
