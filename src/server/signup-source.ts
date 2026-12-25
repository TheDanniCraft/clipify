import "server-only";
import { eq } from "drizzle-orm";
import { db, type QueryClient } from "@/db/client";
import { oauthClient } from "@/db/auth-schema";

export type SignupClient = "chatgpt" | "claude" | "other";
export type SignupSource = { signupSource: "web" } | { signupSource: "connected_app"; signupClient: SignupClient };

function host(uri: string) {
	try {
		return new URL(uri).hostname.toLowerCase();
	} catch {
		return "";
	}
}

const within = (hostname: string, domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);

/** Registered metadata names a product family for reporting only; it never grants access. */
export function classifySignupClient(client: { clientId: string; name?: string | null; redirectUris?: readonly string[] | null }): SignupClient {
	const hosts = [client.clientId, ...(client.redirectUris ?? [])].map(host);
	const name = client.name?.trim().toLowerCase() ?? "";
	if (hosts.some((value) => within(value, "chatgpt.com") || within(value, "openai.com")) || name.startsWith("chatgpt")) return "chatgpt";
	if (hosts.some((value) => within(value, "claude.ai") || within(value, "claude.com") || within(value, "anthropic.com")) || name.startsWith("claude")) return "claude";
	return "other";
}

/**
 * Sign-ups that start inside an AI app carry the provider-verified authorization
 * request through Twitch. Its absence means the creator signed up on the website.
 */
export async function resolveSignupSource(authorizationQuery: unknown, client: QueryClient = db): Promise<SignupSource> {
	if (typeof authorizationQuery !== "string" || !authorizationQuery) return { signupSource: "web" };
	const clientId = new URLSearchParams(authorizationQuery).get("client_id");
	if (!clientId) return { signupSource: "web" };
	try {
		const [registered] = await client.select({ name: oauthClient.name, redirectUris: oauthClient.redirectUris }).from(oauthClient).where(eq(oauthClient.clientId, clientId)).limit(1);
		return { signupSource: "connected_app", signupClient: classifySignupClient({ clientId, ...registered }) };
	} catch {
		// Reporting detail must not block a sign-up.
		return { signupSource: "connected_app", signupClient: classifySignupClient({ clientId }) };
	}
}
