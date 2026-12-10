/** @jest-environment ./test/helpers/pgliteEnvironment.cjs */
import type { PGlite as PGliteDatabase } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

let client: ReturnType<typeof drizzle>;
let user: Record<string, unknown> | false;
let clips: Record<string, unknown>[];
let access: Record<string, unknown>;
jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({
	get db() {
		return client;
	},
}));
jest.mock("@actions/auth", () => ({ validateAuth: async () => user }));
jest.mock("@/auth/authorize-operation", () => ({ authorizeCreatorOperation: async () => access }));
jest.mock("@actions/twitch", () => ({ getAppAccessToken: async () => null, getUsersDetailsBulk: async () => [] }));
jest.mock("@/server/creator-library", () => ({ readCreatorLibrary: async () => ({ ok: true, complete: true, clips, categories: [] }) }));

import { getClippedRecap, lockInVotes, setRecapPublic } from "@actions/clipped";
import { readPublicCreator, readSavedRecap } from "@/server/clipped";

declare const PGlite: typeof import("@electric-sql/pglite").PGlite;
let database: PGliteDatabase;
const clip = (id: string, views: number) => ({ id, title: "one tap", url: "", creator_id: "ann", creator_name: "ann", created_at: "2026-03-03T20:00:00Z", view_count: views, duration: 20, game_id: "", vod_offset: null, video_id: "", thumbnail_url: null });
const publish = (isPublic: boolean, year = 2026) => setRecapPublic({ timeZone: "UTC", year, isPublic });
const open = async (year?: number) => {
	const result = await getClippedRecap({ timeZone: "UTC", year });
	if (!result.ok) throw new Error(result.code);
	return result;
};

describe("public recaps (embedded PostgreSQL)", () => {
	beforeAll(async () => {
		database = new PGlite();
		client = drizzle(database);
		// Minimal isolated database fixture, never a production migration.
		await database.exec(`
			CREATE TABLE users (id varchar PRIMARY KEY, username varchar, disabled boolean NOT NULL DEFAULT false);
			CREATE TABLE user_content_states (user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE, content_key varchar NOT NULL, state varchar NOT NULL, state_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, content_key));
		`);
	}, 30000);
	beforeEach(async () => {
		await database.exec("TRUNCATE users CASCADE; INSERT INTO users VALUES ('me', 'Nova', false), ('other', 'Other', false); INSERT INTO user_content_states VALUES ('me', 'guided-welcome', 'dismissed')");
		user = { id: "me", username: "Nova", avatar: null };
		clips = [clip("a", 10)];
		access = { allowed: true, accessPath: "owner" };
	});
	afterAll(async () => {
		await database?.close();
	});

	it("keeps a recap private until its creator publishes it", async () => {
		expect(await open()).toMatchObject({ isPublic: false, years: [2026] });
		expect(await readPublicCreator("nova")).toMatchObject({ id: "me", years: [] });
		expect(await publish(true)).toEqual({ ok: true });
		expect(await open()).toMatchObject({ isPublic: true, years: [2026] });
		expect(await readPublicCreator("NOVA")).toMatchObject({ id: "me", username: "Nova", years: [2026] });
		expect(await readPublicCreator("other")).toMatchObject({ years: [] });
	});

	it("keeps showing the recap as it was published", async () => {
		await publish(true);
		clips = [clip("a", 999), clip("b", 5)];
		expect((await open()).recap.stats?.views).toBe(10);
		expect((await readSavedRecap("me", 2026))?.stats?.views).toBe(10);
		await publish(false);
		expect(await open()).toMatchObject({ isPublic: false, recap: { stats: { views: 1004 } } });
	});

	it("hides one year without touching anything else", async () => {
		await publish(true);
		await database.exec("INSERT INTO user_content_states SELECT user_id, 'clipped:2025', state FROM user_content_states WHERE content_key = 'clipped:2026'");
		expect((await open()).years).toEqual([2026, 2025]);
		await publish(false);
		expect((await readPublicCreator("nova"))?.years).toEqual([2025]);
		expect((await database.query("SELECT content_key FROM user_content_states ORDER BY 1")).rows).toEqual([{ content_key: "clipped:2025" }, { content_key: "guided-welcome" }]);
	});

	it("starts with 2026 and never shows a year that hasn't come", async () => {
		jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "test" });
		expect(await publish(true, 2025)).toMatchObject({ ok: false, code: "INVALID_INPUT" });
		expect(await publish(true, 2027)).toMatchObject({ ok: false, code: "INVALID_INPUT" });
		expect((await open(2022)).recap.year).toBe(2026);
		jest.restoreAllMocks();
	});

	it("refuses visitors, admins viewing the account, and empty recaps", async () => {
		user = { id: "me", username: "Nova", adminView: { active: true } };
		expect(await publish(true)).toMatchObject({ ok: false, code: "FORBIDDEN" });
		user = false;
		expect(await publish(true)).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
		user = { id: "me", username: "Nova", avatar: null };
		clips = [];
		expect(await publish(true)).toMatchObject({ ok: false, code: "EMPTY_RECAP" });
		expect((await readPublicCreator("nova"))?.years).toEqual([]);
	});

	it("keeps the recap, its votes and its link to the creator, whatever role a team member has", async () => {
		await publish(true);
		for (const decision of [
			{ allowed: true, accessPath: "direct" },
			{ allowed: true, accessPath: "agency" },
			{ allowed: false, code: "PERMISSION_DENIED" },
		]) {
			access = decision;
			expect(await getClippedRecap({ timeZone: "UTC" })).toEqual({ ok: false, code: "FORBIDDEN" });
			expect(await lockInVotes({ year: 2026, votes: {} })).toEqual({ ok: false, code: "FORBIDDEN" });
			expect(await publish(true)).toEqual({ ok: false, code: "FORBIDDEN" });
			expect(await publish(false)).toEqual({ ok: false, code: "FORBIDDEN" });
		}
		expect((await readPublicCreator("nova"))?.years).toEqual([2026]);
		access = { allowed: true, accessPath: "owner" };
		expect((await open()).votes).toBeNull();
	});

	it("counts the first votes on every device, before and after publishing", async () => {
		expect(await open()).toMatchObject({ canVote: true, votes: null });
		expect(await lockInVotes({ year: 2026, votes: { sharpshooter: "ann" } })).toEqual({ ok: true, votes: { sharpshooter: "ann" } });
		expect(await lockInVotes({ year: 2026, votes: { sharpshooter: "bob", rookie: "bob" } })).toEqual({ ok: true, votes: { sharpshooter: "ann" } });
		expect((await open()).votes).toEqual({ sharpshooter: "ann" });
		expect(await readPublicCreator("nova")).toMatchObject({ years: [] });
		await publish(true);
		expect((await open()).votes).toEqual({ sharpshooter: "ann" });
		await publish(false);
		expect((await open()).votes).toEqual({ sharpshooter: "ann" });
		expect(JSON.stringify(await readSavedRecap("me", 2026))).not.toContain("votes");
	});

	it("remembers a skipped vote and refuses votes that make no sense", async () => {
		for (const votes of [null, "ann", { "Not a role": "ann" }, { sharpshooter: "" }, { sharpshooter: "a".repeat(2001) }]) expect(await lockInVotes({ year: 2026, votes: votes as never })).toEqual({ ok: false, code: "INVALID_INPUT" });
		expect(await lockInVotes({ year: 2027, votes: {} })).toEqual({ ok: false, code: "INVALID_INPUT" });
		expect((await open()).votes).toBeNull();
		await lockInVotes({ year: 2026, votes: {} });
		expect((await open()).votes).toEqual({});
	});

	it("lets an admin who views the account look, but not vote", async () => {
		user = { id: "me", username: "Nova", avatar: null, adminView: { active: true } };
		expect(await open()).toMatchObject({ canVote: false });
		expect(await lockInVotes({ year: 2026, votes: {} })).toEqual({ ok: false, code: "FORBIDDEN" });
	});

	it("closes public recaps with the account", async () => {
		await publish(true);
		await database.exec("UPDATE users SET disabled = true WHERE id = 'me'");
		expect(await readPublicCreator("nova")).toBeNull();
		await database.exec("DELETE FROM users WHERE id = 'me'");
		expect(await readSavedRecap("me", 2026)).toBeNull();
	});
});
