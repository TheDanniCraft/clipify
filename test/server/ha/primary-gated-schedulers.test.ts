/** @jest-environment node */
export {};
// Every background scheduler asks shouldRunBackgroundJob on each tick, so a former primary stops by itself.
const shouldRunBackgroundJob = jest.fn();
jest.mock("@/server/ha/primary", () => ({ shouldRunBackgroundJob: (...args: unknown[]) => shouldRunBackgroundJob(...args) }));
jest.mock("server-only", () => ({}));
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: jest.fn() }));

const work = {
	reconcileRevokedUsersBatch: jest.fn(),
	refreshCommunitySnapshot: jest.fn(),
	runnerWhere: jest.fn(),
	consentConnect: jest.fn(),
	suspendDueDatabaseAccountDeletions: jest.fn(),
	endDueDatabaseAgencyAllocations: jest.fn(),
	isMcpSchemaReady: jest.fn(),
	overlayExecute: jest.fn(),
	metricsGauge: jest.fn(),
	dbSelect: jest.fn(),
};

jest.mock("@lib/entitlements", () => ({ reconcileRevokedUsersBatch: (...args: unknown[]) => work.reconcileRevokedUsersBatch(...args) }));
jest.mock("@lib/community", () => ({ refreshCommunitySnapshot: (...args: unknown[]) => work.refreshCommunitySnapshot(...args) }));
jest.mock("@/db/client", () => ({
	db: {
		update: () => ({ set: () => ({ where: (...args: unknown[]) => work.runnerWhere(...args) }) }),
		execute: (...args: unknown[]) => work.overlayExecute(...args),
		select: (...args: unknown[]) => work.dbSelect(...args),
	},
	dbPool: { connect: (...args: unknown[]) => work.consentConnect(...args) },
}));
jest.mock("@/server/account-lifecycle/database-purge", () => ({ purgeDueDatabaseAccounts: jest.fn() }));
jest.mock("@/server/notifications/benefit-events", () => ({ queueRevokedGrantEmails: jest.fn(), queueExistingGrantReminders: jest.fn(), queueExistingSubscriptionCancellationReminders: jest.fn() }));
jest.mock("@/server/notifications/delivery", () => ({ deliverDueNotifications: jest.fn() }));
jest.mock("@/server/account-lifecycle/database", () => ({ suspendDueDatabaseAccountDeletions: (...args: unknown[]) => work.suspendDueDatabaseAccountDeletions(...args) }));
jest.mock("@/server/agencies/database", () => ({ endDueDatabaseAgencyAllocations: (...args: unknown[]) => work.endDueDatabaseAgencyAllocations(...args) }));
jest.mock("@/server/billing-migration/jobs", () => ({ runBillingMigrationJobs: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/server/mcp/schema-readiness", () => ({ isMcpSchemaReady: (...args: unknown[]) => work.isMcpSchemaReady(...args) }));
jest.mock("@/server/mcp/cleanup", () => ({ pruneMcpOperationalRecords: jest.fn(), pruneRevokedMcpCredentials: jest.fn(), pruneMcpActivity: jest.fn() }));
jest.mock("@/server/resources/overlay-effects", () => ({ runOverlayRewardEffects: jest.fn(), subscribeOverlayReward: jest.fn() }));
jest.mock("@sentry/nextjs", () => ({ metrics: { gauge: (...args: unknown[]) => work.metricsGauge(...args), count: jest.fn(), distribution: jest.fn() }, captureException: jest.fn(), logger: { info: jest.fn(), error: jest.fn() } }));

type Case = { component: string; start: () => Promise<() => void>; worked: () => jest.Mock; globals: string[] };

const cases: Case[] = [
	{ component: "entitlements-scheduler", start: async () => (await import("@lib/entitlementsScheduler")).startEntitlementsScheduler, worked: () => work.reconcileRevokedUsersBatch, globals: ["__entitlementsSchedulerStarted", "__entitlementsSchedulerTimer", "__entitlementsSchedulerRunning"] },
	{ component: "community-scheduler", start: async () => (await import("@lib/communityScheduler")).startCommunitySnapshotScheduler, worked: () => work.refreshCommunitySnapshot, globals: ["__communitySnapshotSchedulerStarted", "__communitySnapshotSchedulerTimer", "__communitySnapshotSchedulerRunning"] },
	{ component: "runner-scheduler", start: async () => (await import("@lib/runnerScheduler")).startRunnerScheduler, worked: () => work.runnerWhere, globals: ["__runnerSchedulerStarted"] },
	{ component: "consent-retention-scheduler", start: async () => (await import("@lib/consent/retention")).startConsentRetentionScheduler, worked: () => work.consentConnect, globals: ["__consentRetentionSchedulerStarted", "__consentRetentionSchedulerTimer", "__consentRetentionSchedulerRunning"] },
	{ component: "account-lifecycle-scheduler", start: async () => (await import("@lib/accountLifecycleScheduler")).startAccountLifecycleScheduler, worked: () => work.suspendDueDatabaseAccountDeletions, globals: ["__accountLifecycleSchedulerStarted", "__accountLifecycleSchedulerTimer", "__accountLifecycleSchedulerRunning"] },
	{ component: "mcp-cleanup-scheduler", start: async () => (await import("@/server/mcp/cleanup-scheduler")).startMcpCleanupScheduler, worked: () => work.isMcpSchemaReady, globals: ["__mcpCleanupSchedulerStarted", "__mcpCleanupSchedulerRunning", "__mcpCleanupSchedulerTimer"] },
	{ component: "overlay-effect-scheduler", start: async () => (await import("@/server/resources/overlay-effect-scheduler")).startOverlayEffectScheduler, worked: () => work.overlayExecute, globals: ["__overlayEffectSchedulerStarted", "__overlayEffectSchedulerRunning", "__overlayEffectSchedulerTimer"] },
	{ component: "operational-health", start: async () => (await import("@lib/operationalHealth")).startOperationalHealthPublisher, worked: () => work.dbSelect, globals: ["__operationalHealthPublisherStarted", "__operationalHealthPublisherRunning", "__operationalHealthPublisherTimer"] },
];

const environment = process.env;
const state = globalThis as typeof globalThis & Record<string, unknown>;

function clearGlobals(names: string[]) {
	for (const name of names) {
		const value = state[name];
		if (value && typeof value === "object" && "unref" in value) clearInterval(value as ReturnType<typeof setInterval>);
		delete state[name];
	}
}

beforeEach(() => {
	jest.useFakeTimers();
	jest.resetModules();
	for (const mock of Object.values(work)) mock.mockReset();
	work.consentConnect.mockResolvedValue({ query: jest.fn().mockResolvedValue({ rows: [{ locked: false }] }), release: jest.fn() });
	work.isMcpSchemaReady.mockResolvedValue(false);
	work.overlayExecute.mockResolvedValue({ rows: [{ present: false }] });
	work.dbSelect.mockImplementation(() => {
		throw new Error("snapshot collection is outside this test");
	});
	shouldRunBackgroundJob.mockReset();
	process.env = { ...environment, NODE_ENV: "production" };
	delete process.env.NEXT_PHASE;
	delete process.env.DISABLE_BACKGROUND_JOBS;
	jest.spyOn(console, "info").mockImplementation(() => {});
	jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
	for (const entry of cases) clearGlobals(entry.globals);
	jest.clearAllTimers();
	jest.useRealTimers();
	jest.restoreAllMocks();
	process.env = environment;
});

describe.each(cases)("$component", ({ component, start, worked, globals }) => {
	beforeEach(() => clearGlobals(globals));

	test("does no work while the local database is not the primary", async () => {
		shouldRunBackgroundJob.mockResolvedValue(false);
		(await start())();
		await jest.advanceTimersByTimeAsync(0);
		expect(shouldRunBackgroundJob).toHaveBeenCalledWith(component);
		expect(worked()).not.toHaveBeenCalled();
	});

	test("decides on every tick, so a promoted node starts working without a restart", async () => {
		shouldRunBackgroundJob.mockResolvedValueOnce(false).mockResolvedValue(true);
		(await start())();
		await jest.advanceTimersByTimeAsync(0);
		expect(worked()).not.toHaveBeenCalled();
		await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
		expect(worked()).toHaveBeenCalled();
	});
});
