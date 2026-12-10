import { test } from "node:test";
import assert from "node:assert/strict";
import { createMcpPostgresFixture } from "./mcp/postgres";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { twitchCacheTable } from "@/db/schema";
import { staleValidatedClipFilter, unavailableClipFilter } from "@lib/health-counts";

test("creator clip queries constrain the indexed key prefix rather than scan other creators", async () => {
	const fixture = await createMcpPostgresFixture();
	try {
		await fixture.pool.query(`CREATE COLLATION cache_prefix_locale (provider = icu, locale = 'en-US');
		 ALTER TABLE "twitchCache" ALTER COLUMN key TYPE varchar COLLATE cache_prefix_locale;
		 INSERT INTO "twitchCache" (type,key,value)
		 SELECT 'clip','clip:'||owner||':'||clip,'{"clip":{"id":"sample","created_at":"2026-11-01T00:00:00Z","view_count":10}}'
		 FROM generate_series(1,1000) owner CROSS JOIN generate_series(1,50) clip;
		 ANALYZE "twitchCache";`);
		const query = `SELECT count(*)::int FROM "twitchCache" WHERE type='clip' AND key LIKE $1
		 AND (expires_at IS NULL OR expires_at>now())
		 AND coalesce((value::jsonb->>'unavailable')::boolean,false)=false`;
		const plan = await fixture.pool.query(`EXPLAIN (FORMAT JSON) ${query}`, ["clip:274:%"]);
		const serialized = JSON.stringify(plan.rows);
		assert.match(serialized, /twitch_cache_type_key_prefix_idx/);
		assert.match(serialized, /Index Cond/);
		assert.doesNotMatch(serialized, /Seq Scan/);
		assert.equal((await fixture.pool.query(query, ["clip:274:%"])).rows[0].count, 50);
		assert.equal((await fixture.pool.query(query, ["clip:2740:%"])).rows[0].count, 0);
	} finally {
		await fixture.close();
	}
});

test("health sampling counts unavailable and stale clips from partial indexes instead of decoding every payload", async () => {
	const fixture = await createMcpPostgresFixture();
	try {
		// The generated migration follows the merge; the same definition is declared in the Drizzle schema.
		await fixture.pool.query(`CREATE INDEX IF NOT EXISTS twitch_cache_clip_unavailable_idx ON "twitchCache" (fetched_at)
		 WHERE type = 'clip' AND key LIKE 'clip:%' AND (value::jsonb ->> 'unavailable') = 'true';
		 INSERT INTO "twitchCache" (type,key,value,fetched_at)
		 SELECT 'clip','clip:owner:'||n,
		  CASE WHEN n % 100 = 0 THEN '{"unavailable":true}' WHEN n % 50 = 1 THEN '{"lastValidatedAt":"2026-01-01T00:00:00Z"}' ELSE '{"clip":{"id":"sample"}}' END,
		  CASE WHEN n % 50 = 1 THEN '2026-01-01T00:00:00Z'::timestamptz ELSE now() END
		 FROM generate_series(1,50000) n;
		 INSERT INTO "twitchCache" (type,key,value) VALUES ('clip','clips:owner','not JSON: an owner list is not individual clip metadata');
		 ANALYZE "twitchCache";`);
		const dialect = new PgDialect();
		for (const [filter, indexName, expected] of [
			[unavailableClipFilter(), "twitch_cache_clip_unavailable_idx", 500],
			[staleValidatedClipFilter(new Date()), "twitch_cache_clip_validation_idx", 1000],
		] as const) {
			const query = dialect.sqlToQuery(sql`select count(*)::int as count from ${twitchCacheTable} where ${filter}`);
			const serialized = JSON.stringify((await fixture.pool.query(`EXPLAIN (FORMAT JSON) ${query.sql}`, query.params)).rows);
			assert.match(serialized, new RegExp(indexName));
			assert.doesNotMatch(serialized, /Seq Scan/);
			assert.equal((await fixture.pool.query(query.sql, query.params)).rows[0].count, expected);
		}
	} finally {
		await fixture.close();
	}
});
