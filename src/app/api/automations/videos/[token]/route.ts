import { readHostedVideo } from "@/server/autopost/hosted-video";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };

/** A platform collects a video it was asked to post. The address is the permission, and it only works for a short time. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
	const bytes = await readHostedVideo((await params).token);
	if (!bytes) return new Response(null, { status: 404, headers });
	const video = { ...headers, "Content-Type": "video/mp4", "Accept-Ranges": "bytes" };
	const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range")?.trim() ?? "");
	if (!range || (!range[1] && !range[2])) return new Response(new Uint8Array(bytes), { headers: { ...video, "Content-Length": String(bytes.length) } });
	// "bytes=-500" asks for the last 500 bytes.
	const start = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2]));
	const end = range[1] && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
	if (start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${bytes.length}` } });
	return new Response(new Uint8Array(bytes.subarray(start, end + 1)), { status: 206, headers: { ...video, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${bytes.length}` } });
}
