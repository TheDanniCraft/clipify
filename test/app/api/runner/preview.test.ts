/** @jest-environment node */

const mockRunnerFindFirst = jest.fn();
const mockSessionFindFirst = jest.fn();
const mockValidateAuth = jest.fn();
const mockAuthorizeCreatorOperation = jest.fn(async ({ creatorId }: { creatorId: string }) => {
	const actor = await mockValidateAuth();
	if (!actor) return { allowed: false, code: "AUTHENTICATION_REQUIRED" };
	const allowed = actor.id === creatorId;
	return allowed ? { allowed: true, accessPath: actor.id === creatorId ? "owner" : "direct", creator: { id: creatorId }, authUserId: actor.id, sessionId: "test", creatorOrganizationId: `org:${creatorId}` } : { allowed: false, code: "ACCESS_PATH_REQUIRED" };
});

jest.mock("@/db/client", () => ({
	db: {
		query: {
			runnersTable: { findFirst: (...args: unknown[]) => mockRunnerFindFirst(...args) },
			streamSessionsTable: { findFirst: (...args: unknown[]) => mockSessionFindFirst(...args) },
		},
	},
}));

jest.mock("@actions/auth", () => ({
	validateAuth: (...args: unknown[]) => mockValidateAuth(...args),
}));

jest.mock("@actions/rateLimit", () => ({
	tryRateLimit: jest.fn().mockResolvedValue({ success: true, remaining: 39 }),
}));
jest.mock("@/auth/authorize-operation", () => ({ authorizeCreatorOperation: (input: { creatorId: string }) => mockAuthorizeCreatorOperation(input) }));

const RUNNER_ID = "4f6c2a1e-8b3d-4c5e-9a7f-1b2c3d4e5f60";

describe("runner preview route", () => {
	beforeEach(() => {
		jest.resetModules();
		jest.clearAllMocks();
		mockRunnerFindFirst.mockResolvedValue({ id: RUNNER_ID, ownerId: "owner-1" });
		mockSessionFindFirst.mockResolvedValue({ id: "session-1", runnerId: RUNNER_ID, overlayId: "overlay-1" });
	});

	it("serves cached preview frames by runner id to the runner owner", async () => {
		mockValidateAuth.mockResolvedValue({ id: "owner-1" });
		const { POST, GET } = await import("@/app/api/runner/preview/route");
		const image = "data:image/jpeg;base64,ZmFrZQ==";

		const post = await POST(
			new Request("https://clipify.us/api/runner/preview", {
				method: "POST",
				headers: { authorization: "Bearer cl_run_token", "content-type": "application/json" },
				body: JSON.stringify({ overlayId: "overlay-1", image }),
			}),
		);
		expect(post.status).toBe(200);

		const get = await GET(new Request(`https://clipify.us/api/runner/preview?runnerId=${RUNNER_ID}`));
		expect(get.status).toBe(200);
		await expect(get.json()).resolves.toEqual({ image });
	});

	it("requires authentication before reading a preview frame", async () => {
		mockValidateAuth.mockResolvedValue(null);
		const { GET } = await import("@/app/api/runner/preview/route");

		const get = await GET(new Request(`https://clipify.us/api/runner/preview?runnerId=${RUNNER_ID}`));

		expect(get.status).toBe(401);
	});

	it("does not serve preview frames to users without runner owner access", async () => {
		const { POST, GET } = await import("@/app/api/runner/preview/route");
		const image = "data:image/jpeg;base64,ZmFrZQ==";
		await POST(
			new Request("https://clipify.us/api/runner/preview", {
				method: "POST",
				headers: { authorization: "Bearer cl_run_token", "content-type": "application/json" },
				body: JSON.stringify({ overlayId: "overlay-1", image }),
			}),
		);
		mockValidateAuth.mockResolvedValue({ id: "other-user" });

		const get = await GET(new Request(`https://clipify.us/api/runner/preview?runnerId=${RUNNER_ID}`));

		expect(get.status).toBe(403);
	});

	it("rejects malformed runner ids without querying the database", async () => {
		const { GET } = await import("@/app/api/runner/preview/route");

		const get = await GET(new Request("https://clipify.us/api/runner/preview?runnerId=runner-1"));

		expect(get.status).toBe(400);
		expect(mockRunnerFindFirst).not.toHaveBeenCalled();
	});
});
