/** @jest-environment node */

import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

describe("container database migrations", () => {
	it("fails clearly when DATABASE_URL is missing", () => {
		const result = spawnSync(process.execPath, [join(process.cwd(), "scripts/run-migrations.mjs")], {
			cwd: process.cwd(),
			encoding: "utf8",
			env: { ...process.env, DATABASE_URL: "" },
		});

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("DATABASE_URL is required to run database migrations");
	});

	it("uses the migration journal for production", () => {
		const contents = readFileSync(join(process.cwd(), "Dockerfile"), "utf8");

		expect(contents).toContain("node scripts/run-migrations.mjs && node scripts/start-server.mjs");
		expect(contents).not.toContain("drizzle-kit/bin.cjs migrate");
		expect(contents).not.toContain("drizzle-kit/bin.cjs push");
		expect(contents).not.toContain("sleep infinity");
	});

	it("keeps schema changes out of preview container startup", () => {
		const contents = readFileSync(join(process.cwd(), "Dockerfile-preview"), "utf8");

		expect(contents).toContain("ENV NODE_ENV=production");
		expect(contents).not.toContain("ENV NODE_ENV=development");
		expect(contents).toContain('"--command", "node scripts/start-server.mjs"');
		expect(contents).toContain("/app/drizzle.config.ts ./drizzle.config.ts");
		expect(contents).toContain("/app/tsconfig.json ./tsconfig.json");
		expect(contents).toContain("/app/src ./src");
		expect(contents).not.toContain("node scripts/run-migrations.mjs");
		expect(contents).not.toContain("drizzle-kit/bin.cjs migrate");
		expect(contents).not.toContain("drizzle-kit/bin.cjs push");
		expect(contents).not.toContain("sleep infinity");
	});

	it("fingerprints preview web and Runner artifacts with the same verification keys", () => {
		const contents = readFileSync(join(process.cwd(), "Dockerfile-preview"), "utf8");

		expect(contents).toContain("preview-execution-public-keys.json");
		expect(contents).toContain("export RUNNER_EXECUTION_PUBLIC_KEYS=");
		expect(contents).toContain("node scripts/fingerprint-runner.mjs --write-context src/app/lib/runnerContext.generated.ts");
	});
});
