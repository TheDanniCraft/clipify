import { randomBytes } from "node:crypto";
import { getVerifiedSessionPrincipal } from "@/auth/session-principal";
import { completeAutopostConnection, connectableProviderSchema } from "@/server/autopost/oauth";
import { resolveBaseUrl } from "@lib/baseUrl";

const messages: Record<string, string> = {
	access_denied: "The connection was cancelled.",
	account_already_linked_to_different_user: "This account is connected to another Clipify login. Disconnect it there first.",
	autopost_unavailable: "This connection is not available yet.",
	discord_install_failed: "Discord did not add Clipify to a server. Try again and choose a server.",
	expired: "This connection request expired. Return to Clipify and try again.",
	instagram_professional_required: "Instagram only allows posting to Professional (Business or Creator) accounts. Switch the account type in the Instagram app and try again.",
	tiktok_scope_missing: "TikTok did not grant permission to post videos. Try again and allow posting.",
};

/** Popup completion after Better Auth handles the provider callback; reports back to the Automations page. */
export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
	const provider = connectableProviderSchema.safeParse((await params).provider);
	const url = new URL(request.url);
	const error = url.searchParams.get("error");
	const nonce = randomBytes(18).toString("base64");
	let result: { success: boolean; code?: string; connectionId?: string } = { success: false, code: "invalid" };
	try {
		const principal = await getVerifiedSessionPrincipal(request.headers);
		if (!principal) result = { success: false, code: "expired" };
		else if (error) result = { success: false, code: error };
		else if (provider.success) result = await completeAutopostConnection(principal, provider.data);
	} catch {
		result = { success: false, code: "provider_unavailable" };
	}
	const origin = resolveBaseUrl().origin;
	const text = result.success ? "Account connected. You can close this window." : result.code && Object.hasOwn(messages, result.code) ? messages[result.code] : "Could not connect the account. Return to Clipify and try again.";
	const data = JSON.stringify({ type: "autopost-connection", provider: provider.success ? provider.data : null, success: result.success, message: text, connectionId: result.connectionId ?? null }).replaceAll("<", "\\u003c");
	const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
	return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Clipify account connection</title><body><p>${escaped}</p><script nonce="${nonce}">if(window.opener){window.opener.postMessage(${data},${JSON.stringify(origin)});window.close()}</script></body></html>`, {
		headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'` },
	});
}
