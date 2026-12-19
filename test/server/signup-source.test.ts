/** @jest-environment node */
import { classifySignupClient, resolveSignupSource } from "@/server/signup-source";
import type { QueryClient } from "@/db/client";

function clientReturning(rows: unknown[] | Error) {
	const limit = jest.fn(() => (rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows)));
	return { client: { select: () => ({ from: () => ({ where: () => ({ limit }) }) }) } as unknown as QueryClient, limit };
}

test.each([
	[{ clientId: "https://chatgpt.com/oauth/client.json" }, "chatgpt"],
	[{ clientId: "dyn-1", redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"] }, "chatgpt"],
	[{ clientId: "dyn-2", name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] }, "claude"],
	[{ clientId: "dyn-3", redirectUris: ["https://claude.com/api/mcp/auth_callback"] }, "claude"],
	[{ clientId: "dyn-4", name: "Cursor", redirectUris: ["cursor://anysphere.cursor-mcp/oauth/callback"] }, "other"],
	[{ clientId: "dyn-5", redirectUris: ["https://notclaude.ai.example/callback"] }, "other"],
])("classifies registered AI app %# for reporting", (client, expected) => expect(classifySignupClient(client)).toBe(expected));

test("a sign-up without an authorization request came from the website", async () => {
	const { client, limit } = clientReturning([]);
	await expect(resolveSignupSource(undefined, client)).resolves.toEqual({ signupSource: "web" });
	await expect(resolveSignupSource("scope=openid", client)).resolves.toEqual({ signupSource: "web" });
	expect(limit).not.toHaveBeenCalled();
});

test("a sign-up inside an AI app names the registered app family", async () => {
	const { client } = clientReturning([{ name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] }]);
	await expect(resolveSignupSource("client_id=dyn-2&scope=creator%3Aread", client)).resolves.toEqual({ signupSource: "connected_app", signupClient: "claude" });
});

test("an unavailable client registry still records the AI-app source", async () => {
	const { client } = clientReturning(new Error("database unavailable"));
	await expect(resolveSignupSource("client_id=https%3A%2F%2Fchatgpt.com%2Foauth%2Fclient.json", client)).resolves.toEqual({ signupSource: "connected_app", signupClient: "chatgpt" });
});
