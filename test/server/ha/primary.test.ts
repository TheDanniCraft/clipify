/** @jest-environment node */
export {};
const query = jest.fn();
jest.mock("@/db/client", () => ({ dbPool: { query: (...args: unknown[]) => query(...args) } }));

const environment = process.env;
const state = globalThis as typeof globalThis & Record<string, unknown>;

async function load() {
	jest.resetModules();
	return import("@/server/ha/primary");
}

function recovery(inRecovery: boolean) {
	return { rows: [{ in_recovery: inRecovery }] };
}

beforeEach(() => {
	query.mockReset();
	process.env = { ...environment };
	delete process.env.DISABLE_BACKGROUND_JOBS;
	delete state.__haPrimaryState;
	delete state.__haBackgroundJobsPaused;
	jest.spyOn(console, "warn").mockImplementation(() => {});
	jest.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
	process.env = environment;
});

describe("checkLocalDatabasePrimary", () => {
	test("a writable database is the primary", async () => {
		query.mockResolvedValue(recovery(false));
		const { checkLocalDatabasePrimary } = await load();
		await expect(checkLocalDatabasePrimary()).resolves.toBe(true);
		expect(query).toHaveBeenCalledWith("SELECT pg_is_in_recovery() AS in_recovery");
	});

	test("a replica in recovery is not the primary", async () => {
		query.mockResolvedValue(recovery(true));
		const { checkLocalDatabasePrimary } = await load();
		await expect(checkLocalDatabasePrimary()).resolves.toBe(false);
	});

	test("an unreachable database is not the primary", async () => {
		query.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
		const { checkLocalDatabasePrimary } = await load();
		await expect(checkLocalDatabasePrimary()).resolves.toBe(false);
	});

	test("an empty answer is not the primary", async () => {
		query.mockResolvedValue({ rows: [] });
		const { checkLocalDatabasePrimary } = await load();
		await expect(checkLocalDatabasePrimary()).resolves.toBe(false);
	});

	test("a hanging database is not the primary once the timeout passes", async () => {
		jest.useFakeTimers();
		query.mockReturnValue(new Promise(() => {}));
		const { checkLocalDatabasePrimary } = await load();
		const result = checkLocalDatabasePrimary(1_500);
		await jest.advanceTimersByTimeAsync(1_499);
		let settled = false;
		void result.then(() => (settled = true));
		await Promise.resolve();
		expect(settled).toBe(false);
		await jest.advanceTimersByTimeAsync(1);
		await expect(result).resolves.toBe(false);
		expect(jest.getTimerCount()).toBe(0);
	});
});

describe("isLocalDatabasePrimary", () => {
	test("reuses a fresh answer and asks again after it expires", async () => {
		query.mockResolvedValue(recovery(false));
		const { isLocalDatabasePrimary } = await load();
		await expect(isLocalDatabasePrimary(1_000)).resolves.toBe(true);
		await expect(isLocalDatabasePrimary(2_999)).resolves.toBe(true);
		expect(query).toHaveBeenCalledTimes(1);
		query.mockResolvedValue(recovery(true));
		await expect(isLocalDatabasePrimary(3_000)).resolves.toBe(false);
		expect(query).toHaveBeenCalledTimes(2);
	});

	test("concurrent callers share one database question", async () => {
		let answer: (value: unknown) => void = () => {};
		query.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const { isLocalDatabasePrimary } = await load();
		const first = isLocalDatabasePrimary(1_000);
		const second = isLocalDatabasePrimary(1_000);
		answer(recovery(false));
		await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
		expect(query).toHaveBeenCalledTimes(1);
	});
});

describe("shouldRunBackgroundJob", () => {
	test("only the database decides; the startup override is not consulted per tick", async () => {
		process.env.DISABLE_BACKGROUND_JOBS = "true";
		query.mockResolvedValue(recovery(false));
		const { shouldRunBackgroundJob } = await load();
		await expect(shouldRunBackgroundJob("entitlements-scheduler")).resolves.toBe(true);
	});

	test("jobs run on the primary without noise", async () => {
		query.mockResolvedValue(recovery(false));
		const { shouldRunBackgroundJob } = await load();
		await expect(shouldRunBackgroundJob("entitlements-scheduler")).resolves.toBe(true);
		expect(console.warn).not.toHaveBeenCalled();
		expect(console.info).not.toHaveBeenCalled();
	});

	test("pausing and resuming is logged once per change, not per job", async () => {
		const { shouldRunBackgroundJob, resetPrimaryStateForTests } = await load();
		query.mockResolvedValue(recovery(true));
		await expect(shouldRunBackgroundJob("entitlements-scheduler")).resolves.toBe(false);
		resetPrimaryStateForTests();
		await expect(shouldRunBackgroundJob("community-scheduler")).resolves.toBe(false);
		expect(console.warn).toHaveBeenCalledTimes(1);
		expect(console.warn).toHaveBeenCalledWith("[ha] background_jobs_paused", { component: "entitlements-scheduler", reason: "local database is not the writable primary" });

		resetPrimaryStateForTests();
		query.mockResolvedValue(recovery(false));
		await expect(shouldRunBackgroundJob("runner-scheduler")).resolves.toBe(true);
		resetPrimaryStateForTests();
		await expect(shouldRunBackgroundJob("community-scheduler")).resolves.toBe(true);
		expect(console.info).toHaveBeenCalledTimes(1);
		expect(console.info).toHaveBeenCalledWith("[ha] background_jobs_resumed", { component: "runner-scheduler" });
	});
});
