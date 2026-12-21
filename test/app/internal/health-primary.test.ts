/** @jest-environment node */
export {};
const checkLocalDatabasePrimary = jest.fn();
jest.mock("@/server/ha/primary", () => ({ checkLocalDatabasePrimary: (...args: unknown[]) => checkLocalDatabasePrimary(...args) }));

async function load() {
	return import("@/app/internal/health/primary/route");
}

beforeEach(() => checkLocalDatabasePrimary.mockReset());

describe("GET /internal/health/primary", () => {
	test("the node next to the writable database is healthy", async () => {
		checkLocalDatabasePrimary.mockResolvedValue(true);
		const { GET } = await load();
		const response = await GET();
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		await expect(response.text()).resolves.toBe("");
		expect(checkLocalDatabasePrimary).toHaveBeenCalledWith(2_000);
	});

	test("a replica or unreachable database takes the node out of the load balancer", async () => {
		checkLocalDatabasePrimary.mockResolvedValue(false);
		const { GET } = await load();
		const response = await GET();
		expect(response.status).toBe(503);
		expect(response.headers.get("cache-control")).toBe("no-store");
		await expect(response.text()).resolves.toBe("");
	});

	test("the answer is never cached or prerendered", async () => {
		const route = await load();
		expect(route.dynamic).toBe("force-dynamic");
		expect(route.revalidate).toBe(0);
	});
});
