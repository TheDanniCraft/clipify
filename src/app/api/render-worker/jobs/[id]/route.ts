import { hasRenderWorkerAuthorization } from "@lib/internalAuthorization";
import { readBoundedResponse } from "@lib/clipExport";
import { EXPORT_LIMITS, isCompleteMp4 } from "@/server/clip-media";
import { completeRender, expectsRender } from "@/server/render-worker/broker";
import { renderFailureSchema, WORKER_HEADER } from "@/server/render-worker/protocol";

export const dynamic = "force-dynamic";

/** A render worker delivers a finished video, or the reason why there is none. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
	if (!hasRenderWorkerAuthorization(request)) return new Response("Unauthorized", { status: 401 });
	const { id } = await params;
	const worker = request.headers.get(WORKER_HEADER) ?? "";
	const gone = () => Response.json({ error: "job_gone" }, { status: 410 });
	if (!expectsRender(id, worker)) return gone();
	if (request.headers.get("content-type")?.startsWith("application/json")) {
		const failure = renderFailureSchema.safeParse(await request.json().catch(() => null));
		return completeRender(id, worker, new Error(failure.success ? failure.data.error : "render_failed")) ? new Response(null, { status: 204 }) : gone();
	}
	let bytes: Uint8Array<ArrayBuffer>;
	try {
		bytes = await readBoundedResponse(new Response(request.body), EXPORT_LIMITS.file, request.signal);
	} catch {
		return Response.json({ error: "invalid_video" }, { status: 400 });
	}
	if (!isCompleteMp4(bytes)) return Response.json({ error: "invalid_video" }, { status: 400 });
	return completeRender(id, worker, bytes) ? new Response(null, { status: 204 }) : gone();
}
