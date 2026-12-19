/** @jest-environment node */
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ db: {} }));
jest.mock("@/auth/authorize-operation", () => ({
	authorizeTrustedCreatorOperation: jest.fn(async () => ({ allowed: true, creator: { id: "creator-1", username: "Creator", avatar: null } })),
	listTrustedCreatorPermissions: jest.fn(async ({ permissions }: { permissions: string[] }) => new Set(permissions)),
}));
jest.mock("@lib/entitlements", () => ({ resolveUserEntitlements: jest.fn(async () => ({ effectivePlan: "pro" })) }));
jest.mock("@/server/clip-cache", () => ({ clipCrawlerStatus: jest.fn() }));
jest.mock("@/server/product-outcomes", () => ({ hasProductOutcome: jest.fn() }));

import { getCapabilities } from "@/server/mcp/creators";
import { hasProductOutcome } from "@/server/product-outcomes";

// Every count query resolves to one row, so the creator already has one overlay.
const client = { select: () => ({ from: () => ({ where: async () => [{ count: 1 }], innerJoin: () => ({ where: async () => [{ count: 1 }] }) }) }) };
const principal = { grantId: "grant", generation: 1, creators: [{ creatorId: "creator-1" }] } as never;

test("an overlay that never played leads to its OBS link", async () => {
	jest.mocked(hasProductOutcome).mockResolvedValueOnce(false);
	const capabilities = await getCapabilities(principal, "creator-1", client as never);
	expect(capabilities.setup.nextSteps).toEqual([expect.objectContaining({ tool: "get_overlay_link" })]);
});

test("an unreadable playback history still answers, without suggesting OBS setup again", async () => {
	jest.mocked(hasProductOutcome).mockRejectedValueOnce(new Error("database unavailable"));
	const capabilities = await getCapabilities(principal, "creator-1", client as never);
	expect(capabilities.usage).toMatchObject({ overlays: 1 });
	expect(capabilities.setup.nextSteps).toEqual([]);
});
