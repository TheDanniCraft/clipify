import { checkLocalDatabasePrimary } from "@/server/ha/primary";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Load balancer probe: 200 only when this node's local PostgreSQL is the writable primary.
 * Unauthenticated by design and without a body, so it reveals nothing beyond up or down.
 */
export async function GET() {
	const primary = await checkLocalDatabasePrimary(2_000);
	return new Response(null, { status: primary ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
