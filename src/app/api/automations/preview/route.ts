import { getVerifiedSessionPrincipal } from "@/auth/session-principal";
import { renderAutopostPreview } from "@/server/autopost/manage";
import { toPublicResourceError } from "@/server/resources/errors";
import { captureUnexpectedError } from "@lib/sentryServer";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const status: Record<string, number> = { INVALID_INPUT: 400, ACCESS_DENIED: 403, RESOURCE_UNAVAILABLE: 404, CONFLICT: 409 };

/** The finished video of a post that waits for approval. */
export async function GET(request: Request) {
	// Rendering is costly, so other websites may not start it.
	const site = request.headers.get("sec-fetch-site");
	if (site && site !== "same-origin") return Response.json({ error: "Open this preview in Clipify." }, { status: 403, headers });
	const { searchParams } = new URL(request.url);
	try {
		const principal = await getVerifiedSessionPrincipal(request.headers);
		if (!principal) return Response.json({ error: "Sign in again to manage automations." }, { status: 401, headers });
		const result = await renderAutopostPreview(principal, { ownerId: searchParams.get("ownerId"), id: searchParams.get("id") }, request.signal);
		if (!result.success) return Response.json({ error: result.error }, { status: status[result.code] ?? 503, headers });
		return new Response(result.video.bytes as BodyInit, { headers: { ...headers, "Content-Type": result.video.mimeType } });
	} catch (cause) {
		if (request.signal.aborted) return new Response(null, { status: 499, headers });
		const error = toPublicResourceError(cause);
		if (error.code === "SERVICE_UNAVAILABLE") captureUnexpectedError(cause, "autopost", "render-preview");
		return Response.json({ error: error.message }, { status: status[error.code] ?? 503, headers });
	}
}
