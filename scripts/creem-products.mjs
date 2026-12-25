#!/usr/bin/env bun
// Creates or updates Clipify's Creem products. Creem treats a create with an existing
// external_id as an update, so this is safe to run repeatedly against test and live mode.
// It also turns on abandoned cart recovery and the cancel reason email on every product, and
// creates the permanent early supporter discounts when their codes are set in the environment. A discount that
// changed is deleted and created again, because Creem only lets its name change, unless the code was already used.
// --discounts-expire=YYYY-MM-DD makes the early supporter codes stop working after that day (end of day, UTC),
// usually the migration cutoff. Subscriptions that already use a code keep their discount.
// Automatic affiliate enrollment has no API setting: turn it on per product in the Creem dashboard.
//   CREEM_API_KEY=creem_test_... bun scripts/creem-products.mjs [--dry-run] [--only-gifts] [--discounts-expire=2027-02-28]
import { Creem } from "creem";
import { CREEM_GIFT_PRODUCTS, CREEM_PRODUCTS, EARLY_SUPPORTER_CODE_ENV, EARLY_SUPPORTER_DISCOUNT_MINOR } from "../src/app/lib/creemCatalog.ts";

const apiKey = process.env.CREEM_API_KEY;
if (!apiKey) {
	console.error("CREEM_API_KEY is required");
	process.exit(1);
}
const server = process.env.CREEM_SERVER ?? (apiKey.startsWith("creem_test_") ? "test" : "prod");
const dryRun = process.argv.includes("--dry-run");
const creem = new Creem({ apiKey, server });
const expireArgument = process.argv.find((argument) => argument.startsWith("--discounts-expire="))?.split("=")[1];
const discountsExpireAt = expireArgument ? new Date(`${expireArgument}T23:59:59Z`) : undefined;
if (expireArgument && (!/^\d{4}-\d{2}-\d{2}$/.test(expireArgument) || Number.isNaN(discountsExpireAt.getTime()))) {
	console.error("--discounts-expire needs a date like 2027-02-28");
	process.exit(1);
}

for (const spec of CREEM_GIFT_PRODUCTS) {
	const body = {
		externalId: spec.externalId,
		name: spec.name,
		description: spec.description,
		price: spec.price,
		currency: spec.currency,
		billingType: "onetime",
		taxMode: process.env.CREEM_TAX_MODE === "exclusive" ? "exclusive" : "inclusive",
		taxCategory: "saas",
		metadata: { product: "pro_gift", months: String(spec.months) },
	};
	if (dryRun) {
		console.log(`[dry-run] ${server}: would upsert ${spec.externalId} (${spec.price / 100} ${spec.currency}, one-time)`);
		continue;
	}
	const { result: product } = await creem.products.create({ createProductRequestEntity: body, idempotencyKey: `clipify-${spec.externalId}-${spec.price}` });
	console.log(`${server}: ${spec.externalId} -> ${product.id}`);
}
// Adding the gifts must not touch the subscription products and discounts.
if (process.argv.includes("--only-gifts")) process.exit(0);

for (const spec of CREEM_PRODUCTS) {
	const body = {
		externalId: spec.externalId,
		name: spec.name,
		description: spec.description,
		price: spec.price,
		currency: spec.currency,
		billingType: "recurring",
		billingPeriod: spec.billingPeriod,
		taxMode: process.env.CREEM_TAX_MODE === "exclusive" ? "exclusive" : "inclusive",
		taxCategory: "saas",
		metadata: { product: spec.product, cycle: spec.cycle },
		abandonedCartRecoveryEnabled: true,
		cancelReasonEmailEnabled: true,
	};
	if (dryRun) {
		console.log(`[dry-run] ${server}: would upsert ${spec.externalId} (${spec.price / 100} ${spec.currency})`);
		continue;
	}
	const { result: product } = await creem.products.create({ createProductRequestEntity: body, idempotencyKey: `clipify-${spec.externalId}-${spec.price}` });
	console.log(`${server}: ${spec.externalId} -> ${product.id}`);
}

for (const spec of CREEM_PRODUCTS) {
	const envName = EARLY_SUPPORTER_CODE_ENV[spec.cycle];
	const code = process.env[envName]?.trim();
	if (!code) {
		console.warn(`${envName} is not set: skipping the early supporter discount for ${spec.externalId}`);
		continue;
	}
	const body = { externalId: `clipify_early_supporter_${spec.cycle}`, name: `Early supporter (${spec.cycle})`, code, type: "fixed", amount: EARLY_SUPPORTER_DISCOUNT_MINOR[spec.cycle], currency: spec.currency, duration: "forever", appliesToProductExternalIds: [spec.externalId], ...(discountsExpireAt ? { expiryDate: discountsExpireAt } : {}) };
	const existing = await findDiscount(code);
	const summary = `${body.externalId} (${body.amount / 100} ${spec.currency} off ${spec.externalId}, forever${discountsExpireAt ? `, code expires ${discountsExpireAt.toISOString()}` : ""})`;
	if (existing && sameDiscount(existing, body)) {
		console.log(`${server}: discount ${body.externalId} already up to date`);
		continue;
	}
	// Creem only lets an existing discount be renamed, so a changed one is replaced. A used code is left alone:
	// deleting it could end the discount for the subscriptions that already have it.
	if (existing && (existing.redeemCount ?? 0) > 0) {
		console.error(`${server}: discount ${body.externalId} was already used ${existing.redeemCount} times and differs from ${summary}; change it in the Creem dashboard instead`);
		process.exitCode = 1;
		continue;
	}
	if (dryRun) {
		console.log(`[dry-run] ${server}: would ${existing ? "replace" : "create"} discount ${summary}`);
		continue;
	}
	if (existing) await creem.discounts.delete({ id: existing.id });
	await creem.discounts.create({ createDiscountRequestEntity: body });
	console.log(`${server}: discount ${body.externalId} ${existing ? "replaced" : "created"} for ${spec.externalId}`);
}

/** The discount that uses this code, or null when there is none yet. */
async function findDiscount(code) {
	try {
		return await creem.discounts.get({ discountCode: code });
	} catch (error) {
		if (error?.statusCode === 404) return null;
		throw error;
	}
}

/** Whether a stored discount already has the amount, duration and expiry the script would set. Without --discounts-expire an existing expiry is kept. */
function sameDiscount(existing, body) {
	const expiry = (date) => (date ? new Date(date).getTime() : null);
	const expiryMatches = !body.expiryDate || expiry(existing.expiryDate) === expiry(body.expiryDate);
	return existing.status === "active" && existing.type === body.type && existing.amount === body.amount && existing.duration === body.duration && expiryMatches;
}
