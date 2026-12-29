import "./clip-library-provider-preload.mjs";
import "./browser-admin-provider-preload.mjs";
// Controlled provider metadata for the isolated actual-Next browser acceptance.
// Native OAuth, SDK transport and application authorization remain real.
import { Pool } from "pg";
import { browserDatabaseUrl } from "./browser-database.cjs";
import { googleDiscovery } from "./google-discovery.mjs";
const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.href === "https://accounts.google.com/.well-known/openid-configuration") return Response.json(googleDiscovery);
	// Nothing leaves the machine. Only the email confirmation journey gets its mail accepted.
	if (url.origin === "https://mail.example.invalid") {
		const { to } = JSON.parse(String(init?.body ?? "{}"));
		const accepted = /^reported\.[a-f0-9-]{36}@example\.invalid$/.test(String(to));
		return accepted ? Response.json({ emailId: "isolated-browser-mail" }) : Response.json({ error: { code: "BAD_REQUEST", message: "Mail is not delivered in browser tests" } }, { status: 400 });
	}
	// The Automations journey lists the channels of the server its fixture connected.
	if (url.origin === "https://discord.com") {
		const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
		if (url.pathname === "/api/v10/guilds/123456789012345678/roles" && headers.get("Authorization") === "Bot isolated-discord-bot")
			return Response.json([
				{ id: "123456789012345678", name: "@everyone", position: 0, permissions: "3072", mentionable: true },
				{ id: "323456789012345678", name: "Clip Fans", position: 3, permissions: "0", mentionable: true },
				{ id: "423456789012345678", name: "Regulars", position: 2, permissions: "0", mentionable: true },
				{ id: "523456789012345678", name: "Mods", position: 4, permissions: "0", mentionable: false },
			]);
		if (url.pathname === "/api/v10/guilds/123456789012345678/channels" && headers.get("Authorization") === "Bot isolated-discord-bot")
			return Response.json([
				{ id: "223456789012345678", type: 0, name: "clips", position: 1 },
				{ id: "323456789012345678", type: 2, name: "Voice", position: 0 },
			]);
		return Response.json({ message: "Unknown Guild", code: 10004 }, { status: 404 });
	}
	// The review of a TikTok post shows what TikTok allows for the connected account.
	if (url.href === "https://open.tiktokapis.com/v2/post/publish/creator_info/query/") return Response.json({ data: { creator_nickname: "Fixture Tok", privacy_level_options: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"], comment_disabled: false, duet_disabled: true, stitch_disabled: false, max_video_post_duration_sec: 600 }, error: { code: "ok" } });
	const ids = url.searchParams.getAll("id");
	if (url.origin !== "https://api.twitch.tv" || url.pathname !== "/helix/clips" || ids.length !== 1 || !/^SdkBrowser_[a-f0-9-]{36}$/.test(ids[0])) return nativeFetch(input, init);
	const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
	if (headers.get("Authorization") !== "Bearer isolated-dashboard-fixture-token" || headers.get("Client-Id") !== "isolated-browser-client") throw new Error("Unexpected controlled provider credential context");
	const creatorId = `e2e-creator-${ids[0].slice("SdkBrowser_".length)}`;
	const { rows } = await pool.query("SELECT username FROM users WHERE id=$1 AND disabled=false", [creatorId]);
	if (rows.length !== 1) return Response.json({ data: [] });
	return Response.json({ data: [{ id: ids[0], title: "Official SDK added clip", duration: 10, broadcaster_id: creatorId, broadcaster_name: rows[0].username, creator_name: rows[0].username, created_at: new Date().toISOString(), thumbnail_url: "https://example.invalid/sdk-clip.png", url: `https://clips.twitch.tv/${ids[0]}` }] });
};
process.once("beforeExit", () => void pool.end());
