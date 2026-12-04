#!/usr/bin/env bun
// Creates or updates Clipify's Creem products. Creem treats a create with an existing
// external_id as an update, so this is safe to run repeatedly against test and live mode.
//   CREEM_API_KEY=creem_test_... bun scripts/creem-products.mjs [--dry-run]
import { Creem } from "creem";
import { CREEM_PRODUCTS } from "../src/app/lib/creemCatalog.ts";

const apiKey = process.env.CREEM_API_KEY;
if (!apiKey) {
	console.error("CREEM_API_KEY is required");
	process.exit(1);
}
const server = process.env.CREEM_SERVER ?? (apiKey.startsWith("creem_test_") ? "test" : "prod");
const dryRun = process.argv.includes("--dry-run");
const creem = new Creem({ apiKey, server });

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
		metadata: { product: spec.product, cycle: spec.cycle, tier: spec.tier },
	};
	if (dryRun) {
		console.log(`[dry-run] ${server}: would upsert ${spec.externalId} (${spec.price / 100} ${spec.currency})`);
		continue;
	}
	const { result: product } = await creem.products.create({ createProductRequestEntity: body, idempotencyKey: `clipify-${spec.externalId}-${spec.price}` });
	console.log(`${server}: ${spec.externalId} -> ${product.id}`);
}
