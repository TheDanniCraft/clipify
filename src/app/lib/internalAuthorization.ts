import crypto from "crypto";

function secureEqual(a: string, b: string) {
	try {
		const aBuffer = Buffer.from(a);
		const bBuffer = Buffer.from(b);
		if (aBuffer.length !== bBuffer.length) return false;
		return crypto.timingSafeEqual(aBuffer, bBuffer);
	} catch {
		return false;
	}
}

function hasBearerToken(request: Request, token: string | undefined) {
	if (!token) return false;

	const authorization = request.headers.get("authorization") ?? "";
	if (!authorization.toLowerCase().startsWith("bearer ")) return false;
	return secureEqual(authorization.slice(7).trim(), token);
}

export const hasInstanceHealthAuthorization = (request: Request) => hasBearerToken(request, process.env.INSTANCE_HEALTH_TOKEN);

/** Without a token no render worker can connect, and Clipify renders everything itself. */
export const hasRenderWorkerAuthorization = (request: Request) => hasBearerToken(request, process.env.RENDER_WORKER_TOKEN);
