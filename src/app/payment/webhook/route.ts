/* istanbul ignore file */
"use server";
import { recordConversionOperation } from "@/server/conversion-health";
import { recordProductOutcome } from "@/server/product-outcomes";
import { queueProPaymentEmail } from "@/server/notifications/pro-events";
import { resolveBillingProductForPrice } from "@/server/billingCatalog";
import { BillingProduct } from "@types";

import { headers } from "next/headers";
import { NextResponse } from "next/server";
import Stripe from "stripe";

import { getStripe } from "@actions/subscription";
import { db } from "@/db/client";
import { usersTable } from "@/db/schema";
import { syncStripeSubscription } from "@/server/billing";
import { syncAgencyStripeSubscription } from "@/server/agencies/billing-sync";
import { captureUnexpectedError } from "@lib/sentryServer";
import { eq } from "drizzle-orm";
import { claimBillingWebhookEvent, failBillingWebhookEvent, finishBillingWebhookEvent, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS } from "@/server/billing-webhook-claim";

const webhookSecret = process.env.STRIPE_WEBHOOK_KEY || "";
async function getCanonicalSubscription(stripe: Stripe, subscription: string | Stripe.Subscription | null) {
	const subscriptionId = typeof subscription === "string" ? subscription : subscription?.id;
	if (!subscriptionId) throw new Error("Checkout session has no subscription");
	return stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price.product"] });
}

async function processEvent(stripe: Stripe, event: Stripe.Event) {
	switch (event.type) {
		case "refund.created":
		case "refund.updated": {
			const refund = event.data.object as Stripe.Refund;
			if (refund.status !== "succeeded" || refund.amount <= 0 || !refund.charge) return;
			const charge = await stripe.charges.retrieve(typeof refund.charge === "string" ? refund.charge : refund.charge.id);
			const customerId = typeof charge.customer === "string" ? charge.customer : charge.customer?.id;
			if (!customerId) return;
			const owners = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.stripeCustomerId, customerId)).limit(2);
			// Refunds are a creator billing guardrail, not a deduction from Pro invoice revenue.
			if (owners.length === 1) await recordProductOutcome({ outcome: "refund_succeeded", creatorId: owners[0].id, key: refund.id, occurredAt: new Date(event.created * 1000), metadata: { amountMinor: refund.amount, currency: refund.currency } });
			return;
		}
		case "checkout.session.completed":
		case "checkout.session.async_payment_succeeded": {
			const session = await stripe.checkout.sessions.retrieve((event.data.object as Stripe.Checkout.Session).id, { expand: ["subscription"] });
			const subscription = await getCanonicalSubscription(stripe, session.subscription);
			const agency = await syncAgencyStripeSubscription(subscription, event.created, true);
			if (agency.handled) return;
			if (typeof event.created === "number") await syncStripeSubscription(subscription, session.client_reference_id, event.created);
			else await syncStripeSubscription(subscription, session.client_reference_id);
			return;
		}
		case "customer.subscription.created":
		case "customer.subscription.updated":
		case "customer.subscription.deleted": {
			const subscription = await getCanonicalSubscription(stripe, event.data.object as Stripe.Subscription);
			const agency = await syncAgencyStripeSubscription(subscription, event.created, false);
			if (agency.handled) return;
			if (typeof event.created === "number") await syncStripeSubscription(subscription, null, event.created);
			else await syncStripeSubscription(subscription);
			return;
		}
		case "invoice.paid":
		case "invoice.payment_failed": {
			const invoice = event.data.object as Stripe.Invoice;
			const subscription = await getCanonicalSubscription(stripe, invoice.parent?.subscription_details?.subscription ?? null);
			const agency = await syncAgencyStripeSubscription(subscription, event.created, event.type === "invoice.paid");
			if (agency.handled) return;
			const result = await syncStripeSubscription(subscription, null, event.created);
			if (event.type === "invoice.payment_failed") await recordProductOutcome({ outcome: "payment_failed", creatorId: result.userId, key: event.id, occurredAt: new Date(event.created * 1000), metadata: { currency: invoice.currency, billingReason: invoice.billing_reason ?? "unknown" } });
			if (event.type === "invoice.paid" && invoice.status === "paid") {
				const products = await Promise.all(subscription.items.data.map((item) => resolveBillingProductForPrice(item.price)));
				if (products.includes(BillingProduct.Pro))
					await db.transaction(async (tx) => {
						await queueProPaymentEmail({ userId: result.userId, subscriptionId: subscription.id, invoiceId: invoice.id, amountPaid: invoice.amount_paid, billingReason: invoice.billing_reason }, tx);
						if (invoice.amount_paid > 0) await recordProductOutcome({ outcome: "payment_verified", creatorId: result.userId, key: invoice.id, occurredAt: new Date(event.created * 1000), metadata: { amountMinor: invoice.amount_paid, currency: invoice.currency, billingReason: invoice.billing_reason ?? "unknown", ...(subscription.metadata?.analyticsFeature ? { feature: subscription.metadata?.analyticsFeature } : {}) } }, tx);
					});
			}
			return;
		}
		default:
			return;
	}
}

export async function POST(req: Request) {
	const body = await req.text();
	const stripe = await getStripe();
	const signature = (await headers()).get("stripe-signature") || "";

	let event: Stripe.Event;
	try {
		event = stripe.webhooks.constructEvent(body, signature, webhookSecret, WEBHOOK_SIGNATURE_TOLERANCE_SECONDS);
	} catch (error) {
		const message = error instanceof Error ? error.message : "Unknown signature error";
		console.error(`Stripe webhook signature verification failed: ${message}`);
		return NextResponse.json({ error: message }, { status: 400 });
	}

	recordConversionOperation("webhookReceived");
	const handledEvents = new Set(["refund.created", "refund.updated", "checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed"]);
	if (!handledEvents.has(event.type)) return NextResponse.json({});

	const claim = await claimBillingWebhookEvent("stripe", event);
	if (claim.status === "processed") return NextResponse.json({ duplicate: true });
	if (claim.status === "busy") return NextResponse.json({ error: "Webhook event is already being processed" }, { status: 503, headers: { "Retry-After": "30" } });

	try {
		await processEvent(stripe, event);
		recordConversionOperation("webhookProcessed");
		await finishBillingWebhookEvent("stripe", event.id, claim.processingStartedAt);
		return NextResponse.json({});
	} catch (error) {
		recordConversionOperation("webhookFailed");
		const message = error instanceof Error ? error.message : "Unknown Stripe webhook error";
		await failBillingWebhookEvent("stripe", event.id, claim.processingStartedAt, message);
		console.error(`Stripe webhook failed: ${message} | EVENT TYPE: ${event.type}`);
		captureUnexpectedError(error, "stripe-webhook", event.type);
		return NextResponse.json({ error: message }, { status: 500 });
	}
}
