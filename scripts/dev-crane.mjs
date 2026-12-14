// Runs Payload Bay Crane for local development, so Stripe, Creem and Twitch webhooks reach the local dev server. Start the dev server first, then run `bun run app:crane`.
import { spawn } from "node:child_process";
import { craneEnvironment } from "./start-server.mjs";

const crane = craneEnvironment();
if (!crane) {
	console.error("PAYLOADBAY_CRANE_TOKEN is not set in this environment.");
	process.exit(1);
}

const child = spawn(process.env.PAYLOADBAY_CRANE_BIN || "crane", [], { stdio: "inherit", env: crane });
child.once("error", (error) => {
	console.error(`Payload Bay Crane could not start: ${error.message}. Install it with: brew install payloadbay/tap/crane`);
	process.exit(1);
});
child.once("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
