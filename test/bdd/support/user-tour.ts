import { spawn } from "node:child_process";
import { once } from "node:events";
import { test as base } from "playwright-bdd";
import { createMcpPostgresFixture } from "../../support/mcp/postgres";
import { browserProviderEnvironment } from "../../support/mcp/browser-database.cjs";
export { expect } from "@playwright/test";
type TourFixture = Awaited<ReturnType<typeof createMcpPostgresFixture>>;
export type TourWorld = { origin: string; fixture: TourFixture; owner?: { creatorId: string; creatorOrganizationId: string; overlayId: string; playlistId: string }; result?: unknown };
type TourServer = { origin: string; fixture: TourFixture; reset: () => Promise<void>; stop: () => Promise<void> };

async function startTourServer(deploymentId: string | undefined): Promise<TourServer> {
	const fixture = await createMcpPostgresFixture();
	const env: NodeJS.ProcessEnv = {
		PATH: process.env.PATH,
		...(deploymentId ? { SOURCE_COMMIT: deploymentId } : {}),
		HOME: process.env.HOME,
		NODE_ENV: "production",
		APP_ENV: "test",
		E2E_TEST_MODE: "true",
		DISABLE_BACKGROUND_JOBS: "true",
		RUNNER_ARTIFACT_SOURCE: "local",
		ENCRYPTION_SECRET: "clipify-e2e-encryption-secret-not-for-production",
		JWT_SECRET: "clipify-e2e-jwt-secret-not-for-production",
		INSTANCE_HEALTH_TOKEN: "clipify-e2e-instance-health-not-for-production",
		NEXT_PUBLIC_PLAUSIBLE_SCRIPT_NAME: "clipify-e2e",
		...browserProviderEnvironment({ APP_ENV: "test", E2E_TEST_MODE: "true", MCP_BROWSER_PROVIDER_FIXTURE: "true", MCP_BROWSER_DATABASE_URL: fixture.url }, "--max-old-space-size=1024"),
	};
	const child = spawn(process.execPath, ["test/support/user-tour/server.mjs"], { env, stdio: ["ignore", "pipe", "pipe"] });
	let output = "";
	child.stderr.on("data", (chunk) => {
		output = (output + String(chunk)).slice(-6000);
	});
	let origin: string | undefined;
	const stop = async () => {
		if (origin) await fetch(`${origin}/__tour_shutdown__`, { method: "POST", signal: AbortSignal.timeout(5000), headers: { Authorization: "Bearer tour-test-shutdown" } }).catch(() => undefined);
		if (child.exitCode === null && child.signalCode === null) {
			const exited = once(child, "exit");
			child.kill("SIGTERM");
			await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
			if (child.exitCode === null && child.signalCode === null) {
				child.kill("SIGKILL");
				await exited;
			}
		}
		await fixture.close();
	};
	try {
		origin = await new Promise<string>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`Guide server startup timed out: ${output}`)), 30000);
			child.once("exit", (code) => {
				clearTimeout(timer);
				reject(new Error(`Guide server exited ${code}: ${output}`));
			});
			child.stdout.on("data", (chunk) => {
				output = (output + String(chunk)).slice(-6000);
				const match = output.match(/TOUR_SERVER_URL=(http:[/][/]127[.]0[.]0[.]1:[0-9]+)/);
				if (match) {
					clearTimeout(timer);
					resolve(match[1]);
				}
			});
		});
		const tables = await fixture.pool.query<{ name: string }>("SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname IN ('public', 'auth') ORDER BY 1");
		const truncate = `TRUNCATE ${tables.rows.map((row) => row.name).join(", ")} RESTART IDENTITY CASCADE`;
		// Cases may install functions and triggers (e.g. a delayed save); remove any the schema did not start with.
		const functions = "SELECT p.oid::regprocedure::text AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('public', 'auth')";
		const initialFunctions = new Set((await fixture.pool.query<{ name: string }>(functions)).rows.map((row) => row.name));
		const reset = async () => {
			if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Guide server exited ${child.exitCode ?? child.signalCode}: ${output}`);
			for (const { name } of (await fixture.pool.query<{ name: string }>(functions)).rows) if (!initialFunctions.has(name)) await fixture.pool.query(`DROP FUNCTION ${name} CASCADE`);
			await fixture.pool.query(truncate);
		};
		return { origin, fixture, reset, stop };
	} catch (error) {
		await stop();
		throw error;
	}
}

// The production server and its loopback database live for one worker and are
// reused by its tests. Every test still begins with an empty schema: all rows
// are truncated before it receives a fresh world object. A test that observes
// process-wide server state (live socket counts) sets `tourIsolation: "test"`
// and keeps a dedicated server and database, as every test did before.
export const test = base.extend<{ tourWorld: TourWorld; tourIsolation: "worker" | "test" }, { tourServer: () => Promise<TourServer>; deploymentId: string | undefined }>({
	deploymentId: [undefined, { option: true, scope: "worker" }],
	tourIsolation: ["worker", { option: true }],
	trace: "off",
	tourServer: [
		async ({ deploymentId }, provideServer) => {
			let server: Promise<TourServer> | undefined;
			await provideServer(() => {
				if (!server) {
					const started = performance.now();
					server = startTourServer(deploymentId);
					server.then(
						() => console.log(`Guide fixture server ready in ${Math.round(performance.now() - started)} ms`),
						() => (server = undefined),
					);
				}
				return server;
			});
			if (server) await (await server.catch(() => undefined))?.stop();
		},
		{ scope: "worker", timeout: 60000 },
	],
	tourWorld: async ({ tourServer, tourIsolation, deploymentId }, provideWorld) => {
		if (tourIsolation === "test") {
			const server = await startTourServer(deploymentId);
			try {
				console.log("Guide fixture dedicated server ready");
				await provideWorld({ origin: server.origin, fixture: server.fixture });
			} finally {
				await server.stop();
			}
			return;
		}
		const server = await tourServer();
		const started = performance.now();
		await server.reset();
		console.log(`Guide fixture database reset in ${Math.round(performance.now() - started)} ms`);
		await provideWorld({ origin: server.origin, fixture: server.fixture });
	},
});
