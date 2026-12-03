/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { partitionTests, selectBrowserFiles, nativeScenarioPatterns } = require("./test-execution.cjs");

test("local hooks retain migration validation without running application suites", () => {
	const commit = readFileSync(".husky/pre-commit", "utf8");
	assert.match(commit, /check-drizzle-migration-policy/);
	assert.match(commit, /git:staged/);
	assert.doesNotMatch(commit, /typecheck|test:|jest|playwright/);
	assert.doesNotMatch(readFileSync(".husky/pre-push", "utf8"), /pre-push-tests|test:coverage|jest|playwright/);
});
test("authority matrices run in parallel while actual provider deadlines remain isolated", () => {
	const paths = ["test/mcp/integration/authorization-entitlements.test.ts", "test/mcp/integration/authorization-provider-deadline.test.ts"];
	const lanes = partitionTests(paths);
	assert.deepEqual(lanes.quiet, [paths[1]]);
	assert.ok([lanes["database-1"], lanes["database-2"], lanes["database-3"]].flat().includes(paths[0]));
});
test("authority catalogues have a native owner and are excluded from browser execution", () => {
	const files = [".features-gen/bdd/mcp-support/read_authority.feature.spec.js", ".features-gen/bdd/mcp-support/mutation_authority.feature.spec.js", ".features-gen/bdd/mcp-support/browser_overlay_save_ui.feature.spec.js"];
	assert.deepEqual(selectBrowserFiles(files, 0, 1), [files[2]]);
	assert.ok(nativeScenarioPatterns.includes("**/mcp-support/read_authority.feature.spec.js"));
	assert.ok(nativeScenarioPatterns.includes("**/mcp-support/mutation_authority.feature.spec.js"));
});

test("probe-only MCP support scenarios are native-owned while page and server scenarios stay in the browser", () => {
	const gen = (name) => `.features-gen/bdd/mcp-support/${name}.feature.spec.js`;
	const native = [gen("commercial_limits"), gen("overlay_reward_http"), gen("consent"), ".features-gen/bdd/auth-engine-rewrite.feature.spec.js"];
	const browser = [gen("real_consent"), gen("consent_native_query"), gen("sdk_browser"), gen("browser_playlist_drag_ui"), ".features-gen/atdd/auth-engine-rewrite.feature.spec.js"];
	assert.deepEqual(selectBrowserFiles([...native, ...browser], 0, 1), [...browser].sort());
	for (const path of native)
		assert.ok(
			nativeScenarioPatterns.some((pattern) => pattern === `**/${path.replace(".features-gen/", "").replace(/^bdd\/mcp-support\//, "mcp-support/")}`),
			path,
		);
});

test("title edits get a fast dedicated Gitmoji check and browser matrices use an immutable plan", () => {
	const yaml = require("yaml");
	const title = yaml.parse(readFileSync(".github/workflows/pr-title.yml", "utf8"));
	assert.ok(title.on.pull_request.types.includes("edited"));
	assert.match(title.jobs.title.steps.at(-1).run, /check-pr-title/);
	const ci = yaml.parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	assert.equal(ci.jobs["browser-tests"].strategy.matrix, "${{ fromJSON(needs.validation-plan.outputs.browser_matrix) }}");
	assert.ok(ci.jobs["validation-plan"].steps.some((step) => step.id === "browser"));
	assert.ok(ci.jobs["browser-tests"].env.INSTANCE_HEALTH_TOKEN, "health acceptance requires explicit CI runtime authentication");
	assert.ok(ci.jobs.test.steps.some((step) => step.run?.includes("update-browser-durations")));
});

test("CI metadata planning loads the real Playwright config without enabling database fixtures", () => {
	const yaml = require("yaml"),
		{ spawnSync } = require("node:child_process");
	const ci = yaml.parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	const build = ci.jobs["browser-build"],
		step = ci.jobs["validation-plan"];
	const env = { ...process.env, ...build.env, ...step.env, CI: "true" };
	delete env.DATABASE_URL;
	delete env.MCP_BROWSER_DATABASE_URL;
	for (const key of ["JWT_SECRET", "BETTER_AUTH_SECRET", "MCP_TEST_DATABASE_URL", "MCP_TEST_TEMPLATE_ID", "APP_ENV", "E2E_TEST_MODE", "CLIPIFY_E2E_SCHEMA_PUSH"]) delete env[key];
	delete env.GITHUB_OUTPUT;
	delete env.GITHUB_STEP_SUMMARY;
	const result = spawnSync(process.execPath, ["node_modules/playwright-bdd/dist/cli/index.js"], { env, encoding: "utf8", timeout: 30000 });
	assert.equal(result.status, 0, result.stderr);
	assert.equal(build.env.MCP_BROWSER_PROVIDER_FIXTURE, "true");
	assert.equal(step.env.MCP_BROWSER_PROVIDER_FIXTURE, "false");
	const planned = spawnSync(process.execPath, ["scripts/plan-browser-shards.cjs"], { env, encoding: "utf8", timeout: 30000 });
	assert.equal(planned.status, 0, planned.stderr);
	const plan = JSON.parse(readFileSync("test-results/browser-shard-plan.json", "utf8"));
	assert.ok(plan.projects["bdd-chromium"].every((shard) => shard.estimatedSeconds <= 300));
	assert.ok(plan.projects["bdd-chromium"].every((shard) => shard.testIds.length > 0));
	assert.ok(plan.projects["bdd-chromium"].flatMap((shard) => shard.selectors).filter((selector) => selector.includes("/runner-free-pro.feature.spec.js ›")).length > 1);
	const steps = ci.jobs["browser-tests"].steps;
	for (const name of ["📦 Install BDD native presentation dependencies", "🌐 Prepare BDD native presentation browser", "🎞️ Install BDD native media system dependencies"]) assert.equal(steps.find((step) => step.name === name).if, "matrix.native_media == true");
	assert.equal(steps.find((step) => step.name === "🎞️ Prepare frame decoding only where required").if, "matrix.ffmpeg == true && matrix.native_media != true");
});

test("browser jobs share versioned binaries and transfer the exact runtime without build caches", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	assert.ok(ci.jobs.deps.outputs["browser-cache-key"]);
	const build = ci.jobs["browser-build"].steps;
	assert.ok(build.some((step) => step.run?.includes("browser-build-artifact.mjs pack")));
	assert.equal(build.find((step) => step.name === "📦 Share exact browser build").with["compression-level"], 0);
	const steps = ci.jobs["browser-tests"].steps;
	assert.ok(steps.some((step) => step.with?.key === "${{ needs.deps.outputs.browser-cache-key }}"));
	assert.ok(steps.some((step) => step.run?.includes("install-playwright-chromium.sh")));
	assert.ok(steps.some((step) => step.run?.includes("browser-build-artifact.mjs unpack")));
});

test("system-package and browser bootstrap work is bounded without weakening the test gate", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	for (const job of Object.values(ci.jobs))
		for (const step of job.steps ?? []) {
			if (step.run?.includes("install-frame-deps.sh") || step.run?.includes("install-runner-media-deps.sh") || step.run?.includes("install-playwright-chromium.sh")) assert.ok(step["timeout-minutes"] > 0 && step["timeout-minutes"] <= 10);
			assert.doesNotMatch(step.run ?? "", /sudo apt-get/);
		}
	const install = ci.jobs.deps.steps.find((step) => step.run?.includes("bunx playwright install chromium"));
	assert.ok(install["timeout-minutes"] > 0);
	assert.match(install.run, /timeout/);
	assert.equal(ci.jobs["browser-tests"].steps.find((step) => step.name === "📦 Upload successful browser timing evidence").if, "success()");
});

test("merge queue groups run complete validation and every workflow behind a required check", () => {
	const yaml = require("yaml"),
		{ fullValidationRequired } = require("./test-execution.cjs");
	for (const file of ["ci.yml", "pr-title.yml"]) assert.ok("merge_group" in yaml.parse(readFileSync(`.github/workflows/${file}`, "utf8")).on, file);
	assert.equal(fullValidationRequired({ merge_group: {} }, "merge_group"), true);
	const ci = yaml.parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	assert.equal(ci.concurrency["cancel-in-progress"], "${{ github.event_name == 'pull_request' }}", "queued groups are never cancelled by a later push");
});

test("master reuses only verified identical pull request validation", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	assert.equal(ci.on.schedule, undefined, "master never turns red on its own schedule");
	assert.ok("workflow_dispatch" in ci.on, "a manual dispatch always runs complete validation");
	const steps = ci.jobs.changes.steps;
	assert.equal(steps.find((step) => step.id === "reuse").if, "github.event_name == 'push'", "only master pushes may reuse");
	assert.match(steps.find((step) => step.id === "reuse").run, /verify-master-reuse\.mjs/);
	assert.equal(steps.find((step) => step.with?.name === "tested-source").if, "github.event_name == 'pull_request'");
	assert.ok(ci.jobs.changes.permissions.actions === "read");
	for (const [name, job] of Object.entries(ci.jobs)) {
		if (["changes", "deps", "distro-debs"].includes(name)) continue;
		assert.ok([job.needs].flat().includes("changes"), name);
		assert.match(job.if ?? "", /needs\.changes\.outputs\.reused != 'true'/, `${name} must be skipped only by a verified reuse`);
	}
	assert.ok(
		ci.jobs.test.steps.some((step) => step.with?.name === "timing-history"),
		"a reused push carries scheduling history to master",
	);
	const format = ci.jobs.format.steps.find((step) => step.uses?.startsWith("actions/checkout@")).with;
	assert.equal(format.ref, undefined, "pull requests format-check the whole squash diff, as master would");
	assert.equal(format["fetch-depth"], 2);
});

test("Kodiak squash-merges one labelled pull request at a time, including Renovate's routine updates", () => {
	const kodiak = readFileSync(".kodiak.toml", "utf8");
	const setting = (key) => kodiak.match(new RegExp(`^${key.replaceAll(".", "\\.")} = (.+)$`, "m"))?.[1];
	assert.equal(setting("version"), "1");
	assert.equal(setting("method"), '"squash"', "the ruleset allows squash merges only");
	assert.equal(setting("automerge_label"), '"automerge"', "only explicitly queued pull requests merge");
	assert.equal(setting("require_automerge_label"), undefined, "green pull requests must not merge without being queued");
	assert.equal(setting("message.title"), '"pull_request_title"', "squash subjects keep the checked Gitmoji title");
	assert.equal(setting("ignored_usernames"), undefined, "a queued Renovate pull request is updated like any other, or it never merges");
	assert.equal(setting("always"), undefined, "updating every queued branch on each push recreates the CI churn");
	const renovate = JSON.parse(readFileSync("renovate.json", "utf8"));
	assert.equal(renovate.rebaseWhen, "conflicted");
	assert.deepEqual(renovate.gitIgnoredAuthors, ["364551569+kodiak-thedannicraft[bot]@users.noreply.github.com"], "Kodiak's merge commits must not stop Renovate from regenerating its lockfile");
	const routine = renovate.packageRules.find((rule) => rule.groupSlug === "daily-non-major");
	assert.deepEqual(routine.addLabels, ["automerge"], "routine dependency updates queue themselves");
	assert.ok(
		renovate.packageRules.every((rule) => rule === routine || !rule.addLabels?.includes("automerge")),
		"major updates are queued by hand",
	);
});

test("FFmpeg installs restore the runner image's package cache, filled once before the matrices", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	const warm = ci.jobs["distro-debs"].steps;
	const download = warm.find((step) => step.run?.includes("install-cached-debs.sh --download-only ffmpeg"));
	assert.ok(download["timeout-minutes"] > 0 && download["timeout-minutes"] <= 10);
	assert.equal(download["continue-on-error"], true, "a slow mirror in the warm-up job must not block consumers, which fall back themselves");
	assert.ok(warm.some((step) => step.uses === "actions/cache/save@v6"));
	for (const [name, job] of Object.entries(ci.jobs)) {
		const steps = job.steps ?? [];
		const install = steps.findIndex((step) => /install-(frame|runner-media)-deps\.sh/.test(step.run ?? ""));
		if (install < 0) continue;
		assert.ok(job.needs.includes("distro-debs"), name);
		const restore = steps.findIndex((step) => step.uses === "./.github/actions/distro-deb-cache");
		assert.ok(restore >= 0 && restore < install, name);
	}
	const action = require("yaml").parse(readFileSync(".github/actions/distro-deb-cache/action.yml", "utf8"));
	assert.match(action.runs.steps[0].run, /ImageOS.*ImageVersion/);
	assert.match(action.runs.steps[0].env.SCRIPTS, /install-cached-debs\.sh/);
});

test("CI follows the latest Ubuntu image across planning, execution and evidence collection", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	for (const [name, job] of Object.entries(ci.jobs)) {
		if (typeof job["runs-on"] === "string" && job["runs-on"].startsWith("ubuntu-")) assert.equal(job["runs-on"], "ubuntu-latest", name);
	}
});

test("re-running failed jobs cannot shadow passing evidence with a failed attempt's artifact", () => {
	const ci = require("yaml").parse(readFileSync(".github/workflows/ci.yml", "utf8"));
	const steps = Object.values(ci.jobs).flatMap((job) => job.steps ?? []);
	const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
	const sample = (name) => name.replace(/\$\{\{[^}]*\}\}/g, "x");
	const globToRegExp = (glob) => new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
	const downloads = steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
	assert.ok(downloads.some((step) => step.with?.pattern === "coverage-*"));
	for (const download of downloads) {
		const matches = download.with.pattern ? globToRegExp(download.with.pattern) : globToRegExp(download.with.name);
		const consumed = (download.with.pattern ?? download.with.name).replace(/\*/g, "x");
		const producers = uploads.filter((upload) => matches.test(sample(upload.with.name)) || globToRegExp(upload.with.name.replace(/\$\{\{[^}]*\}\}/g, "*")).test(consumed));
		assert.ok(producers.length > 0, `${download.with.pattern ?? download.with.name} has a producer`);
		for (const upload of producers) assert.ok(!/always\(\)|failure\(\)|cancelled\(\)/.test(upload.if ?? ""), `${upload.with.name} is consumed as evidence, so a failed attempt must not upload it (if: ${upload.if})`);
	}
	const lane = ci.jobs["coverage-lanes"].steps;
	const failed = lane.find((step) => step.if === "failure()" && step.uses?.startsWith("actions/upload-artifact@"));
	assert.match(failed.with.name, /^failed-coverage-.*\$\{\{ github\.run_attempt \}\}/, "failure diagnostics stay out of the gate's coverage-* download");
	assert.ok(!globToRegExp("coverage-*").test(sample(failed.with.name)));
});
