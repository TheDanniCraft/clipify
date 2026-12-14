/** @jest-environment node */

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

const script = join(process.cwd(), "scripts/start-server.mjs");

async function loadLauncher() {
	return (await import(script)) as { craneEnvironment: (env: Record<string, string | undefined>) => Record<string, string> | null; restartDelay: (quickExits: number) => number };
}

function freePort() {
	return new Promise<number>((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

async function waitFor(check: () => boolean, timeout = 10_000) {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > timeout) throw new Error("timed out");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

describe("container start with Payload Bay Crane", () => {
	it("runs no Crane without a token", async () => {
		const { craneEnvironment } = await loadLauncher();
		expect(craneEnvironment({ PORT: "3000" })).toBeNull();
		expect(craneEnvironment({ PAYLOADBAY_CRANE_TOKEN: "  " })).toBeNull();
	});

	it("gives Crane only its own settings and limits it to this server", async () => {
		const { craneEnvironment } = await loadLauncher();
		const env = craneEnvironment({ PAYLOADBAY_CRANE_TOKEN: "pabc_test", PORT: "3100", DATABASE_URL: "postgres://secret", STRIPE_SECRET_KEY: "sk_test", PAYLOADBAY_CRANE_GRACE_MS: "5000", PATH: "/usr/bin" });
		expect(env).toEqual({ PAYLOADBAY_URL: "https://app.payloadbay.dev", PAYLOADBAY_CRANE_TOKEN: "pabc_test", PAYLOADBAY_CRANE_ALLOW: "http://127.0.0.1:3100,http://localhost:3100", PAYLOADBAY_CRANE_GRACE_MS: "5000", PATH: "/usr/bin" });
	});

	it("keeps an explicit Payload Bay address and allow list", async () => {
		const { craneEnvironment } = await loadLauncher();
		expect(craneEnvironment({ PAYLOADBAY_CRANE_TOKEN: "pabc_test", PAYLOADBAY_URL: "https://bay.example", PAYLOADBAY_CRANE_ALLOW: "http://app:3000" })).toMatchObject({ PAYLOADBAY_URL: "https://bay.example", PAYLOADBAY_CRANE_ALLOW: "http://app:3000" });
	});

	it("backs off restarts up to a minute", async () => {
		const { restartDelay } = await loadLauncher();
		expect([1, 2, 3, 7, 20].map(restartDelay)).toEqual([1000, 2000, 4000, 60_000, 60_000]);
	});

	it("starts Crane once the server listens, restarts it and stops both together", async () => {
		const dir = mkdtempSync(join(tmpdir(), "clipify-start-"));
		const log = join(dir, "crane.log");
		const port = await freePort();
		writeFileSync(join(dir, "server.js"), `require("node:http").createServer((_, res) => res.end("ok")).listen(${port}, "127.0.0.1"); process.on("SIGTERM", () => process.exit(0));`);
		const crane = join(dir, "crane");
		writeFileSync(crane, `#!${process.execPath}\nconst fs = require("node:fs");\nfs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ token: process.env.PAYLOADBAY_CRANE_TOKEN, secret: process.env.DATABASE_URL ?? null }) + "\\n");\nif (fs.readFileSync(${JSON.stringify(log)}, "utf8").trim().split("\\n").length === 1) process.exit(1);\nprocess.on("SIGTERM", () => { fs.appendFileSync(${JSON.stringify(log)}, "stopped\\n"); process.exit(0); });\nsetInterval(() => {}, 1000);\n`);
		chmodSync(crane, 0o755);
		const child = spawn(process.execPath, [script], { env: { NODE_ENV: "test", PATH: process.env.PATH, PORT: String(port), CLIPIFY_SERVER_ENTRY: join(dir, "server.js"), PAYLOADBAY_CRANE_BIN: crane, PAYLOADBAY_CRANE_TOKEN: "pabc_test", DATABASE_URL: "postgres://secret" }, stdio: "pipe" });
		const read = () => {
			try {
				return readFileSync(log, "utf8").trim().split("\n");
			} catch {
				return [];
			}
		};
		try {
			await waitFor(() => read().length >= 2);
			expect(
				read()
					.slice(0, 2)
					.map((line) => JSON.parse(line)),
			).toEqual([
				{ token: "pabc_test", secret: null },
				{ token: "pabc_test", secret: null },
			]);
			const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
			child.kill("SIGTERM");
			expect(await exited).toBe(0);
			expect(read()).toContain("stopped");
		} finally {
			child.kill("SIGKILL");
			rmSync(dir, { recursive: true, force: true });
		}
	}, 20_000);
});
