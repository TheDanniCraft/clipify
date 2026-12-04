/** @jest-environment ./test/helpers/pgliteEnvironment.cjs */
import type { PGlite as PGliteDatabase } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
jest.mock("server-only", () => ({}));
import { defaultOverlayType } from "@/server/resources/overlay-default-type";
import { OverlayType } from "@types";
import type { QueryClient } from "@/db/client";

declare const PGlite: typeof import("@electric-sql/pglite").PGlite;
let database: PGliteDatabase;
let client: ReturnType<typeof drizzle>;

const cached = (owner: string, id: string, value: Record<string, unknown>) => database.query(`INSERT INTO "twitchCache"(type,key,value) VALUES('clip',$1,$2)`, [`clip:${owner}:${id}`, JSON.stringify(value)]);

beforeAll(async () => {
	database = new PGlite();
	client = drizzle(database);
	// Minimal isolated fixture with the columns the lookup reads, never a production migration.
	await database.exec(`CREATE TABLE "twitchCache" (id uuid DEFAULT gen_random_uuid(), type text NOT NULL, key varchar NOT NULL, value text NOT NULL, fetched_at timestamptz DEFAULT now(), expires_at timestamptz)`);
});
afterAll(async () => database.close());
// The fixture database has only the cache table, not the application schema type.
const lookup = (creatorId: string) => defaultOverlayType(client as unknown as QueryClient, creatorId);
beforeEach(async () => database.exec(`TRUNCATE "twitchCache"`));

test("a channel with featured clips keeps Featured as the default", async () => {
	await cached("100", "a", { clip: { id: "a", is_featured: false } });
	await cached("100", "b", { clip: { id: "b", is_featured: true } });
	expect(await lookup("100")).toBe(OverlayType.Featured);
});

test("a channel without featured clips starts with All clips so the overlay is not empty", async () => {
	await cached("100", "a", { clip: { id: "a", is_featured: false } });
	expect(await lookup("100")).toBe(OverlayType.All);
});

test("a creator whose clips are still being discovered starts with All clips", async () => {
	expect(await lookup("100")).toBe(OverlayType.All);
});

test("deleted featured clips and other creators' featured clips do not count", async () => {
	await cached("100", "gone", { clip: { id: "gone", is_featured: true }, unavailable: true });
	await cached("1000", "other", { clip: { id: "other", is_featured: true } });
	await cached("1_0", "pattern", { clip: { id: "pattern", is_featured: true } });
	expect(await lookup("100")).toBe(OverlayType.All);
	expect(await lookup("1_0")).toBe(OverlayType.Featured);
	expect(await lookup("110")).toBe(OverlayType.All);
});

test("clips stored in the legacy unwrapped shape are read", async () => {
	await cached("100", "legacy", { id: "legacy", is_featured: true });
	expect(await lookup("100")).toBe(OverlayType.Featured);
});
