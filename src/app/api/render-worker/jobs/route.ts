import { hasRenderWorkerAuthorization } from "@lib/internalAuthorization";
import { pollRenderJob } from "@/server/render-worker/broker";
import { renderPollSchema } from "@/server/render-worker/protocol";

export const dynamic = "force-dynamic";

/** A render worker asks for a clip. The answer waits for work, so the worker needs no open port. */
export async function POST(request: Request) {
	if (!hasRenderWorkerAuthorization(request)) return new Response("Unauthorized", { status: 401 });
	const poll = renderPollSchema.safeParse(await request.json().catch(() => null));
	if (!poll.success) return Response.json({ error: "invalid_request" }, { status: 400 });
	const job = await pollRenderJob(poll.data, request.signal);
	return job ? Response.json(job, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 204 });
}
