import { NextResponse } from "next/server";
import { verifyWebhookSignature, parseWebhookEventEntity } from "creem/webhooks";

import { recordConversionOperation } from "@/server/conversion-health";
import { claimBillingWebhookEvent, failBillingWebhookEvent, finishBillingWebhookEvent, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS } from "@/server/billing-webhook-claim";
import { HANDLED_CREEM_EVENTS, processCreemEvent } from "@/server/creem/webhook";
import { captureUnexpectedError } from "@lib/sentryServer";

export const dynamic = "force-dynamic";

/** Creem webhook. Creem retries up to 5 times over about 24 hours and gives up after 15 seconds per attempt. */
export async function POST(req: Request) {
	const body = await req.text();
	const secret = process.env.CREEM_WEBHOOK_SECRET;
	if (!secret) return NextResponse.json({ error: "Creem webhook is not configured" }, { status: 503 });

	try {
		await verifyWebhookSignature(body, req.headers, { secret, toleranceInSeconds: WEBHOOK_SIGNATURE_TOLERANCE_SECONDS });
	} catch (error) {
		const message = error instanceof Error ? error.message : "Invalid signature";
		console.error(`Creem webhook signature verification failed: ${message}`);
		return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
	}

	let event;
	try {
		event = parseWebhookEventEntity(body);
	} catch (error) {
		captureUnexpectedError(error, "creem-webhook", "parse");
		return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
	}

	recordConversionOperation("webhookReceived");
	if (event.eventType === "UNKNOWN" || !HANDLED_CREEM_EVENTS.has(event.eventType)) return NextResponse.json({});

	const claim = await claimBillingWebhookEvent("creem", { id: event.id, type: event.eventType });
	if (claim.status === "processed") return NextResponse.json({ duplicate: true });
	if (claim.status === "busy") return NextResponse.json({ error: "Webhook event is already being processed" }, { status: 503, headers: { "Retry-After": "30" } });

	try {
		await processCreemEvent(event);
		recordConversionOperation("webhookProcessed");
		await finishBillingWebhookEvent("creem", event.id, claim.processingStartedAt);
		return NextResponse.json({});
	} catch (error) {
		recordConversionOperation("webhookFailed");
		const message = error instanceof Error ? error.message : "Unknown Creem webhook error";
		await failBillingWebhookEvent("creem", event.id, claim.processingStartedAt, message);
		console.error(`Creem webhook failed: ${message} | EVENT TYPE: ${event.eventType}`);
		captureUnexpectedError(error, "creem-webhook", event.eventType);
		return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
	}
}
