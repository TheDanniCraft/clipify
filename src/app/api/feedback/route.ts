import { z } from "zod";
import { isSignedByFormbricks, readSurveyAccount, SURVEY_ACCOUNT_FIELD, thankForFeedback } from "@/server/feedback-survey";
import { readBoundedResponse } from "@lib/clipExport";
import { captureUnexpectedError } from "@lib/sentryServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const testSchema = z.object({ event: z.literal("testEndpoint") });
const finishedSchema = z.object({ event: z.literal("responseFinished"), data: z.object({ data: z.record(z.string(), z.unknown()) }) });

function parse(body: string): unknown {
	try {
		return JSON.parse(body);
	} catch {
		return null;
	}
}

/** Formbricks calls this when someone finishes the feedback survey. It tries again after a 5xx answer, up to 5 times. */
export async function POST(request: Request) {
	const bytes = await readBoundedResponse(new Response(request.body), 256 * 1024, request.signal).catch(() => null);
	if (!bytes) return Response.json({ error: "Invalid body" }, { status: 400 });
	const body = new TextDecoder().decode(bytes);
	const event = parse(body);
	// Formbricks only creates a webhook, and its secret, after this test succeeds.
	if (testSchema.safeParse(event).success) return Response.json({});

	const secret = process.env.FORMBRICKS_WEBHOOK_SECRET;
	const giftCode = process.env.FEEDBACK_GIFT_CODE;
	if (!secret || !giftCode) return Response.json({ error: "The survey is not configured" }, { status: 503 });
	if (!isSignedByFormbricks(body, request.headers, secret)) return Response.json({ error: "Invalid signature" }, { status: 401 });

	const finished = finishedSchema.safeParse(event);
	const userId = finished.success ? readSurveyAccount(finished.data.data.data[SURVEY_ACCOUNT_FIELD]) : null;
	// Someone can also answer without an account. There is nobody to thank then.
	if (!userId) return Response.json({});
	try {
		const result = await thankForFeedback(userId, giftCode);
		return Response.json({ thanked: result.ok });
	} catch (error) {
		captureUnexpectedError(error, "feedback-survey", "thank");
		return Response.json({ error: "Could not add the thank-you" }, { status: 500 });
	}
}
