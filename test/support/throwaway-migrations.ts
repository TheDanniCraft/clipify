import { spawnSync } from "node:child_process";
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Copies the committed migrations into a temporary folder and generates the one that is still missing for the schema of this branch.
 * The committed files stay untouched: the Generate Migrations workflow writes them after merge.
 * The folder mirrors the repository, so the production migration script runs from it unchanged.
 */
export function createThrowawayMigrations() {
	const root = mkdtempSync(join(tmpdir(), "clipify-throwaway-migrations-"));
	const remove = () => rmSync(root, { recursive: true, force: true });
	try {
		cpSync(resolve("drizzle"), join(root, "drizzle"), { recursive: true });
		mkdirSync(join(root, "scripts"));
		copyFileSync(resolve("scripts/run-migrations.mjs"), join(root, "scripts/run-migrations.mjs"));
		symlinkSync(resolve("node_modules"), join(root, "node_modules"), "junction");
		writeFileSync(
			join(root, "drizzle.config.ts"),
			`import { resolve } from "node:path";
import base from ${JSON.stringify(resolve("drizzle.config.ts"))};
export default { ...base, out: "./drizzle", schema: [base.schema].flat().map((file) => resolve(${JSON.stringify(process.cwd())}, file)) };
`,
		);
		// The schema imports through the repository's path aliases, which are looked up from the working directory.
		const { paths } = JSON.parse(readFileSync(resolve("tsconfig.json"), "utf8")).compilerOptions as { paths: Record<string, string[]> };
		writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { baseUrl: ".", paths: Object.fromEntries(Object.entries(paths).map(([alias, targets]) => [alias, targets.map((target) => resolve(target))])) } }));
		const result = spawnSync(process.execPath, [resolve("node_modules/drizzle-kit/bin.cjs"), "generate", "--config=drizzle.config.ts"], { cwd: root, env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://127.0.0.1:1/unused" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
		const output = `${result.stdout}${result.stderr}`;
		// drizzle-kit can exit successfully without generating anything, for example when it needs a terminal to ask a question.
		if (result.status !== 0 || !/No schema changes, nothing to migrate|Your SQL migration file/u.test(output)) throw new Error(`Drizzle did not generate the pending migration:\n${output}`);
	} catch (error) {
		remove();
		throw error;
	}
	return { folder: join(root, "drizzle"), script: join(root, "scripts/run-migrations.mjs"), remove };
}
