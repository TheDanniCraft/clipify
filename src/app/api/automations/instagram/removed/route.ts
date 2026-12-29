import { createHash } from "node:crypto";
import { autopostProviderConfiguration } from "@/auth/autopost-providers";
import { removeInstagramPerson } from "@/server/autopost/accounts";
import { readSignedRequestUser } from "@/server/autopost/signed-request";
import { readBoundedResponse } from "@lib/clipExport";
import { resolveBaseUrl } from "@lib/baseUrl";
import { legalDocumentRoutes } from "@lib/legal/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** Meta calls this when someone removes Clipify from Instagram or asks for their data to be deleted. Both delete the same data. */
export async function POST(request: Request) {
	const secret = autopostProviderConfiguration("instagram")?.clientSecret;
	if (!secret) return new Response(null, { status: 404, headers });
	const body = await readBoundedResponse(new Response(request.body), 8192, request.signal).catch(() => null);
	const signed = body && new URLSearchParams(new TextDecoder().decode(body)).get("signed_request");
	const userId = signed ? readSignedRequestUser(signed, secret) : null;
	if (!userId) return Response.json({ error: "Invalid signed_request" }, { status: 400, headers });
	await removeInstagramPerson(userId);
	return Response.json({ url: new URL(`${legalDocumentRoutes.privacyRequests}#instagram`, resolveBaseUrl()).href, confirmation_code: createHash("sha256").update(signed!).digest("hex").slice(0, 16) }, { headers });
}
