import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createMcpPostgresFixture } from "./postgres";

/** Asks the Discord bot for streamers with different creator page settings. */
async function main() {
	const fixture = await createMcpPostgresFixture();
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", NEXT_PUBLIC_BASE_URL: "http://127.0.0.1", DISABLE_BACKGROUND_JOBS: "true", DISCORD_CLIENT_ID: "400000000000000001", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot" });
	const { dbPool } = await import("@/db/client");
	const { handleDiscordInteraction } = await import("@/server/autopost/discord-interactions");
	const { deliverDiscordFollows, queueDiscordFollows } = await import("@/server/autopost/discord-follows");
	const { addVerifiedDiscordClipToModQueue } = await import("@/server/clip-queue");
	const previousFetch = globalThis.fetch;
	const posts: { channel: string; body: string; nonce: string }[] = [];
	let refuse: { status: number; code: number } | null = null;
	globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
		const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
		const path = new URL(String(url)).pathname;
		if (init?.method !== "POST") {
			if (path.endsWith("/channels"))
				return json([
					{ id: "70001", type: 0, name: "clips" },
					{ id: "70002", type: 0, name: "locked", permission_overwrites: [{ id: "90001", type: 0, allow: "0", deny: "2048" }] },
				]);
			return json(path.endsWith("/roles") ? [{ id: "90001", permissions: String(1024 | 2048 | 16384 | 32768) }] : { roles: [] });
		}
		if (refuse) return json({ code: refuse.code, message: "refused" }, refuse.status);
		posts.push({ channel: path.split("/").at(-2)!, body: String(init.body), nonce: JSON.parse(String(init.body)).nonce });
		return json({ id: "1" });
	}) as typeof fetch;
	const q = (text: string, values: unknown[] = []) => fixture.pool.query(text, values);
	try {
		const add = async (name: string, page: { enabled: boolean; visibility: string | null; community: boolean } | null, disabled = false) => {
			await q("INSERT INTO users(id,email,username,avatar,role,plan,disabled) VALUES($1,$2,$1,'','user','free',$3)", [name, `${name}@example.invalid`, disabled]);
			if (page) await q('INSERT INTO "userSettings"(id,creator_page_enabled,creator_page_visibility,show_in_community) VALUES($1,$2,$3,$4)', [name, page.enabled, page.visibility, page.community]);
		};
		await add("listed", { enabled: true, visibility: "discoverable", community: false });
		await add("older_listed", { enabled: true, visibility: null, community: true });
		await add("older_hidden", { enabled: true, visibility: null, community: false });
		await add("unlisted", { enabled: true, visibility: "unlisted", community: true });
		await add("page_off", { enabled: false, visibility: "discoverable", community: true });
		await add("suspended", { enabled: true, visibility: "discoverable", community: true }, true);
		await add("no_settings", null);
		await add("autoposter", { enabled: true, visibility: "unlisted", community: false });
		await q("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,'autoposter',true,'{}'),($2,'unlisted',false,'{}')", [randomUUID(), randomUUID()]);

		const ask = async (streamer: string) => JSON.stringify(await handleDiscordInteraction({ type: 2, data: { name: "clips", options: [{ name: "streamer", value: streamer }] } }));
		for (const name of ["listed", "LISTED", "older_listed"]) assert.match(await ask(name), new RegExp(`Top clips from .*creators/${name.toLowerCase()}`), name);
		for (const name of ["older_hidden", "unlisted", "page_off", "suspended", "no_settings", "unknown"]) assert.match(await ask(name), /has no public clips on Clipify/, name);
		const autoposter = await ask("autoposter");
		assert.match(autoposter, /Top clips from autoposter/);
		assert.doesNotMatch(autoposter, /\/creators\//);

		// Suggestions and following only offer public pages.
		const run = async (name: string, options: Record<string, string> = {}, more: object = {}) => JSON.stringify(await handleDiscordInteraction({ type: 2, guild_id: "90001", channel_id: "70001", data: { name, options: Object.entries(options).map(([key, value]) => ({ name: key, value })) }, ...more }));
		const suggested = JSON.stringify(await handleDiscordInteraction({ type: 4, data: { name: "follow", options: [{ name: "streamer", value: "", focused: true }] } }));
		assert.equal(suggested, JSON.stringify({ type: 8, data: { choices: ["listed", "older_listed"].map((name) => ({ name, value: name })) } }));
		assert.match(JSON.stringify(await handleDiscordInteraction({ type: 4, data: { name: "follow", options: [{ name: "streamer", value: "older_", focused: true }] } })), /older_listed/);
		assert.match(await run("follow", { streamer: "autoposter" }), /has no public creator page/);
		assert.match(await run("follow", { streamer: "listed", channel: "70002" }), /may not post in <#70002>/);
		assert.match(await run("following"), /does not follow anyone yet/);
		assert.match(await run("follow", { streamer: "Listed" }), /now follows \*\*listed\*\*.*best clips after each stream will appear in <#70001>/);
		assert.match(await run("follow", { streamer: "listed", posts: "both" }), /and a message when a stream starts/);
		assert.equal((await q("SELECT 1 FROM discord_follows")).rowCount, 1);
		assert.match(await run("following"), /listed.*70001/);
		assert.match(await run("clips"), /Top clips from listed/);

		// A stream starts, is interrupted and ends: one live message, then the best clips of the whole stream.
		const start = Date.parse("2026-12-20T18:00:00Z");
		const minute = 60_000;
		const iso = (time: number) => new Date(time).toISOString();
		const clip = (id: string, at: number, views: number, owner = "listed") => q("INSERT INTO \"twitchCache\"(type,key,value,fetched_at) VALUES('clip',$1,$2,now())", [`clip:${owner}:${id}`, JSON.stringify({ clip: { id, title: `Clip ${id}`, duration: 20, broadcaster_id: owner, created_at: iso(at), url: `https://clips.twitch.tv/${id}`, view_count: views, creator_name: "viewer" } })]);
		await clip("before", start - 60 * minute, 999);
		for (const [id, at, views] of [
			["one", 5, 10],
			["two", 90, 40],
			["three", 100, 30],
			["four", 110, 20],
		] as const)
			await clip(id, start + at * minute, views);
		const live = (at: number, now = at) => queueDiscordFollows({ ended: [], started: [{ creatorId: "listed", startedAt: iso(at) }] }, now);
		const end = (from: number, to: number) => queueDiscordFollows({ ended: [{ creatorId: "listed", startedAt: iso(from), endedAt: iso(to) }], started: [] }, to);
		await live(start - 300 * minute, start);
		assert.equal(await deliverDiscordFollows(start), 0, "an old stream is not announced");
		await live(start, start + minute);
		assert.equal(await deliverDiscordFollows(start + minute), 1);
		assert.match(posts[0].body, /listed is live on Twitch/);
		assert.equal(posts[0].channel, "70001");
		assert.ok(posts[0].nonce.length <= 25);
		await end(start, start + 60 * minute);
		await live(start + 65 * minute);
		assert.equal(await deliverDiscordFollows(start + 66 * minute), 0, "an interruption is not announced again");
		await end(start + 65 * minute, start + 120 * minute);
		assert.equal(await deliverDiscordFollows(start + 121 * minute), 0, "clips wait until they have settled");
		const settled = start + 156 * minute;
		assert.deepEqual((await Promise.all([deliverDiscordFollows(settled), deliverDiscordFollows(settled)])).sort(), [0, 1], "two servers post once");
		assert.match(posts[1].body, /two.*three.*four/);
		assert.doesNotMatch(posts[1].body, /Clip (one|before)/);
		assert.equal(await deliverDiscordFollows(settled + 60 * minute), 0);

		// A short outage is tried again, a hidden page is not posted, and a deleted channel ends the follow.
		const next = start + 24 * 60 * minute;
		await clip("next", next + minute, 5);
		await end(next, next + 60 * minute);
		refuse = { status: 500, code: 0 };
		assert.equal(await deliverDiscordFollows(next + 96 * minute), 0);
		refuse = null;
		await q("UPDATE \"userSettings\" SET creator_page_visibility='unlisted' WHERE id='listed'");
		assert.equal(await deliverDiscordFollows(next + 102 * minute), 0);
		await q("UPDATE \"userSettings\" SET creator_page_visibility='discoverable' WHERE id='listed'");
		assert.equal(await deliverDiscordFollows(next + 103 * minute), 1);
		assert.match(posts[2].body, /Clip next/);
		await end(next, next + 60 * minute);
		refuse = { status: 403, code: 50001 };
		assert.equal(await deliverDiscordFollows(next + 96 * minute), 0);
		assert.deepEqual((await q("SELECT refusals,clips_due_at FROM discord_follows")).rows, [{ refusals: 1, clips_due_at: null }]);
		await end(next, next + 60 * minute);
		refuse = { status: 404, code: 10003 };
		await deliverDiscordFollows(next + 96 * minute);
		assert.equal((await q("SELECT 1 FROM discord_follows")).rowCount, 0);
		refuse = null;

		// Ten streamers per server, and removing one makes room.
		for (let index = 0; index < 11; index++) await add(`many_${index}`, { enabled: true, visibility: "discoverable", community: false });
		for (let index = 0; index < 10; index++) assert.match(await run("follow", { streamer: `many_${index}` }), /now follows/);
		assert.match(await run("follow", { streamer: "many_10" }), /up to 10 streamers/);
		assert.match(await run("unfollow", { streamer: "MANY_3" }), /no longer follows/);
		assert.match(await run("unfollow", { streamer: "many_3" }), /does not follow that streamer/);
		assert.match(await run("follow", { streamer: "many_10" }), /now follows/);

		// The same clip waits only once, also when two servers handle one click.
		assert.deepEqual((await Promise.all([addVerifiedDiscordClipToModQueue("listed", "two"), addVerifiedDiscordClipToModQueue("listed", "two")])).sort(), [false, true]);
		process.stdout.write(JSON.stringify({ ok: true }));
	} finally {
		globalThis.fetch = previousFetch;
		await dbPool.end();
		await fixture.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
