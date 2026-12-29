import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { keepLargeIds } from "./http";

const payloadSchema = z.object({
	algorithm: z.string().regex(/^HMAC-SHA256$/i),
	user_id: z
		.union([z.string(), z.number()])
		.transform(String)
		.pipe(z.string().regex(/^\d{1,40}$/)),
});

/** Meta signs its callbacks with the app secret: base64url(signature).base64url(payload). */
export function readSignedRequestUser(signedRequest: string, secret: string) {
	const [signature, payload, ...rest] = signedRequest.split(".");
	if (!signature || !payload || rest.length) return null;
	const expected = createHmac("sha256", secret).update(payload).digest();
	const actual = Buffer.from(signature, "base64url");
	if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
	try {
		const parsed = payloadSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"), keepLargeIds));
		return parsed.success ? parsed.data.user_id : null;
	} catch {
		return null;
	}
}
