import { defineConfig, devices } from "@playwright/test";
import { defineBddConfig } from "playwright-bdd";

// Resource detection also respects Linux cgroup memory limits.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { browserServerNodeOptions } = require("./scripts/browser-server-budget.cjs");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { browserProviderEnvironment } = require("./test/support/mcp/browser-database.cjs");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { nativeScenarioPatterns } = require("./scripts/test-execution.cjs");

const baseURL = "http://127.0.0.1:3107";
const bddTestDir = defineBddConfig({
	features: "test/bdd/features/**/*.feature",
	steps: ["test/bdd/steps/**/*.ts", "test/bdd/support/**/*.ts"],
	featuresRoot: "test/bdd/features",
	outputDir: ".features-gen/bdd",
	language: "en",
	missingSteps: "fail-on-gen",
	arityCheck: true,
	quotes: "double",
});
const atddTestDir = defineBddConfig({
	features: "test/atdd/features/**/*.feature",
	steps: ["test/atdd/steps/**/*.ts", "test/atdd/support/**/*.ts"],
	featuresRoot: "test/atdd/features",
	outputDir: ".features-gen/atdd",
	language: "en",
	missingSteps: "fail-on-gen",
	arityCheck: true,
	quotes: "double",
});

const chromium = {
	...devices["Desktop Chrome"],
	baseURL,
};

export default defineConfig({
	globalTeardown: "./test/support/playwright-global-teardown.ts",
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 2 : 0,
	workers: process.env.CI ? 1 : undefined,
	timeout: 60_000,
	expect: { timeout: 5_000 },
	reporter: process.env.CI ? [["line"], ["json"], ["html", { open: "never", outputFolder: "playwright-report" }], ["junit", { outputFile: "test-results/playwright-junit.xml" }]] : [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
	use: {
		baseURL,
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		video: "retain-on-failure",
	},
	// Preserve compiled native probes and evidence from other test stages.
	outputDir: "test-results/browser",
	projects: [
		{
			name: "acceptance-chromium",
			testDir: "./test/acceptance",
			testMatch: "**/*.spec.ts",
			use: chromium,
		},
		{
			name: "atdd-chromium",
			testDir: atddTestDir,
			testIgnore: nativeScenarioPatterns,
			timeout: 180_000,
			use: { ...chromium, trace: "off" },
		},
		{
			name: "bdd-chromium",
			testDir: bddTestDir,
			testIgnore: nativeScenarioPatterns,
			use: { ...chromium, trace: "off" },
		},
		{
			name: "compliance-chromium",
			testDir: "./test/compliance",
			testMatch: "**/*.spec.ts",
			use: chromium,
		},
	],
	webServer: {
		// The custom test server exposes a loopback-only, E2E-gated shutdown hook.
		// Global teardown closes Next before Playwright reaches its unreliable
		// Windows taskkill fallback, while Linux retains the same managed lifecycle.
		command: "node scripts/playwright-server.mjs",
		url: baseURL,
		reuseExistingServer: false,
		timeout: 120_000,
		env: {
			AGENCY_STRIPE_BILLING_ENABLED: "true",
			APP_ENV: "test",
			NODE_ENV: "production",
			// CI supplies an isolated database directly. Local authenticated acceptance
			// runs may opt into the disposable Infisical dev database; the unreachable
			// fallback keeps public/browser-only suites from touching any database.
			DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://clipify_e2e:clipify_e2e@127.0.0.1:1/clipify_e2e",
			DISABLE_BACKGROUND_JOBS: "true",
			E2E_TEST_MODE: "true",
			ENCRYPTION_SECRET: "clipify-e2e-encryption-secret-not-for-production",
			JWT_SECRET: "clipify-e2e-jwt-secret-not-for-production",
			NEXT_PUBLIC_BASE_URL: baseURL,
			NEXT_PUBLIC_PLAUSIBLE_SCRIPT_NAME: "clipify-e2e",
			NODE_OPTIONS: browserServerNodeOptions(process.env.NODE_OPTIONS),
			RUNNER_ARTIFACT_SOURCE: "local",
			SENTRY_AUTH_TOKEN: "",
			SENTRY_DSN: "",
			SENTRY_RELEASE: "",
			...browserProviderEnvironment(process.env, browserServerNodeOptions(process.env.NODE_OPTIONS)),
		},
	},
});
