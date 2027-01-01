import { createMcpPostgresFixture } from "./postgres";
async function main() {
	const fixture = await createMcpPostgresFixture();
	process.env.DATABASE_URL = fixture.url;
	process.env.USESEND_API_KEY = "";
	process.env.CHATWOOT_API_TOKEN = "";
	process.env.CHATWOOT_BASE_URL = "";
	process.env.CHATWOOT_ACCOUNT_ID = "";
	process.env.CHATWOOT_INBOX_IDS = "";
	process.env.APP_ENV = "test";
	process.env.DISABLE_BACKGROUND_JOBS = "true";
	process.env.NEXT_PUBLIC_BASE_URL = "http://127.0.0.1:3107";
	process.env.TWITCH_CLIENT_ID = "isolated-export-client";
	process.env.TWITCH_CLIENT_SECRET = "isolated-export-client-secret";
	process.env.BETTER_AUTH_SECRET = "account-export-fixture-secret-at-least-32-characters";
	const mode = process.argv[2];
	const now = new Date("2026-10-05T00:00:00Z");
	const ownId = "55a14977-cf49-4338-adbd-9d9d50178b83";
	const foreignId = "55a14977-cf49-4338-adbd-9d9d50178b84";
	try {
		await fixture.pool.query(`INSERT INTO auth."user" (id,name,email,email_verified,created_at,updated_at) VALUES ('owner','Owner','owner@example.invalid',true,$1,$1),('foreign','Foreign','foreign@example.invalid',true,$1,$1)`, [now]);
		await fixture.pool.query(`INSERT INTO auth.organization (id,name,slug,created_at) VALUES ('creator-org','Creator','creator-org',$1)`, [now]);
		await fixture.pool.query(`INSERT INTO users (id,email,username,avatar,role,plan) VALUES ('creator','creator@example.invalid','Creator','','user','free')`);
		await fixture.pool.query(`INSERT INTO creator_accounts (creator_id,organization_id,status) VALUES ('creator','creator-org','active')`);
		await fixture.pool.query(`INSERT INTO auth.oauth_client (id,client_id,name,client_secret,redirect_uris,created_at,metadata) VALUES ('client','client','Custom AI','private-client-secret',ARRAY['https://client.example/callback'],$1,$2)`, [now, JSON.stringify({ privateNote: "private-client-metadata" })]);
		for (const [id, actor] of [
			[ownId, "owner"],
			[foreignId, "foreign"],
		]) {
			await fixture.pool.query(`INSERT INTO mcp_connection_grants (id,auth_user_id,client_id,resource,issuer,generation,scopes,active,expires_at,revoked_at) VALUES ($1,$2,'client','https://clipify.example/mcp','https://clipify.example/api/auth',1,ARRAY['creator:read','overlay:read'],true,$3,NULL)`, [id, actor, new Date(now.getTime() + 3600000)]);
			await fixture.pool.query(`INSERT INTO mcp_grant_creators (grant_id,creator_id) VALUES ($1,'creator')`, [id]);
		}
		if (mode === "revoked") await fixture.pool.query("UPDATE mcp_connection_grants SET active=false,revoked_at=$1 WHERE id=$2", [now, ownId]);
		if (mode === "populated") {
			const { recordProductOutcome } = await import("@/server/product-outcomes");
			await recordProductOutcome({ outcome: "creator_created", creatorId: "creator", key: "fixture" });
			await recordProductOutcome({ outcome: "creator_created", creatorId: "foreign", key: "fixture" });
			await fixture.pool.query("INSERT INTO overlays (owner_id,name,status,type) VALUES ('creator','Export overlay','active','All')");
			await fixture.pool.query("INSERT INTO playlists (owner_id,name) VALUES ('creator','Export playlist')");
			await fixture.pool.query("INSERT INTO billing_subscriptions (id,user_id,stripe_customer_id,status) VALUES ('export-subscription','creator','export-customer','active')");
			await fixture.pool.query("INSERT INTO subject (id,\"externalId\") VALUES ('export-subject','owner')");
		}
		if (mode === "persistent") await fixture.pool.query("UPDATE mcp_connection_grants SET expires_at=NULL WHERE id=$1", [ownId]);
		if (mode === "expired") await fixture.pool.query("UPDATE mcp_connection_grants SET expires_at=$1 WHERE id=$2", [now, ownId]);
		if (mode === "unnamed") await fixture.pool.query("UPDATE auth.oauth_client SET name=NULL WHERE client_id='client'");
		if (mode === "empty") await fixture.pool.query("DELETE FROM mcp_connection_grants WHERE auth_user_id='owner'");
		if (mode === "complete") {
			const { symmetricEncrypt } = await import("better-auth/crypto");
			const { auth } = await import("@/auth/config");
			const encryptedAccess = await symmetricEncrypt({ key: (await auth.$context).secretConfig, data: "owner-access-token" });
			await fixture.pool.query("UPDATE users SET username='password is an ordinary username',created_at=$1,last_login=$1 WHERE id='creator'", [now]);
			await fixture.pool.query("INSERT INTO users(id,email,username,avatar,role,plan) VALUES('other-creator','other@example.invalid','Other','','user','free')");
			await fixture.pool.query("INSERT INTO auth.account(id,account_id,provider_id,user_id,access_token,refresh_token,created_at,updated_at) VALUES('owner-account','creator','twitch','owner',$2,'owner-refresh-token',$1,$1),('foreign-account','other-creator','twitch','foreign','foreign-access-token','foreign-refresh-token',$1,$1)", [now, encryptedAccess]);
			await fixture.pool.query("INSERT INTO auth.session(id,token,user_id,created_at,updated_at,expires_at) VALUES('owner-session','owner-session-token','owner',$1,$1,$2),('foreign-session','foreign-session-token','foreign',$1,$1,$2)", [now, new Date(now.getTime() + 3600000)]);
			await fixture.pool.query(`INSERT INTO "twitchCache"(type,key,value) VALUES('clip','clip:creator:own-clip',$1),('clip','clip:other-creator:foreign-clip',$2)`, [JSON.stringify({ clip: { id: "own-clip", title: "my stored clip", broadcaster_id: "creator" } }), JSON.stringify({ clip: { id: "foreign-clip", title: "foreign-private-clip" } })]);
			await fixture.pool.query("INSERT INTO runner_destinations(owner_id,name,provider,rtmp_url,encrypted_stream_key) VALUES('creator','Owned destination','custom','rtmp://stream.example/live',NULL),('other-creator','Foreign destination','custom','rtmp://foreign.example/live',NULL)");
			for (const [creator, actor, name] of [
				["creator", "owner", "Own"],
				["other-creator", "foreign", "Foreign"],
			]) {
				const insert = async (text: string, values: unknown[]) => (await fixture.pool.query(`${text} RETURNING *`, values)).rows[0].id as string;
				const automation = await insert("INSERT INTO autopost_automations(creator_id) VALUES($1)", [creator]);
				const connection = await insert("INSERT INTO autopost_connections(owner_id,provider,external_id,name) VALUES($1,'discord',$2,$3)", [creator, `${name} server id`, `${name} server`]);
				await insert("INSERT INTO autopost_connection_states(digest,owner_id,auth_user_id,session_id,provider,expires_at) VALUES($1,$2,$3,'session','discord',$4)", [`${name} state`, creator, actor, now]);
				const destination = await insert("INSERT INTO autopost_destinations(automation_id,provider,connection_id,target,target_name) VALUES($1,'discord',$2,'1',$3)", [automation, connection, `${name} channel`]);
				const run = await insert("INSERT INTO autopost_runs(automation_id,creator_id,stream_started_at,stream_ended_at,due_at,last_error) VALUES($1,$2,$3,$3,$3,$4)", [automation, creator, now, `${name} run`]);
				await insert("INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,rank,status) VALUES($1,$2,$3,'clip',$4,1,'posted')", [run, destination, creator, `${name} post`]);
				await insert("INSERT INTO discord_approval_notices(run_id) VALUES($1)", [run]);
				await insert("INSERT INTO discord_muted_people(auth_user_id) VALUES($1)", [actor]);
			}
			await fixture.pool.query("INSERT INTO auth.oauth_client(id,client_id,name,client_secret,user_id,redirect_uris,created_at) VALUES('owned-client','owned-client','My app','owned-client-secret','owner',ARRAY['https://myapp.example/callback'],$1)", [now]);
			await fixture.pool.query("INSERT INTO auth.account(id,account_id,provider_id,user_id,access_token,created_at,updated_at) VALUES('legacy-account','legacy','google','owner','$ba$unavailable',$1,$1)", [now]);
			await fixture.pool.query("INSERT INTO auth.member(id,organization_id,user_id,role,created_at) VALUES('owner-member','creator-org','owner','owner',$1)", [now]);
			await fixture.pool.query(`INSERT INTO auth.invitation(id,organization_id,email,inviter_id,expires_at) VALUES('own-invitation','creator-org','owner@example.invalid','owner',$1)`, [now]);
			await fixture.pool.query(`INSERT INTO audit_events(actor_user_id,account_organization_id,target_type,target_id,action,outcome,correlation_id) VALUES('owner','creator-org','creator','creator','export.fixture','success','export-fixture')`);
			await fixture.pool.query(`INSERT INTO notification_outbox(event_type,recipient,authority_organization_id,template_version,scheduled_at,dedupe_key) VALUES('export.fixture','owner@example.invalid','creator-org','v1',$1,'export-fixture')`, [now]);
			await fixture.pool.query(`INSERT INTO overlays(owner_id,name,status,type) VALUES('creator','Own overlay','active','All')`);
			await fixture.pool.query(`INSERT INTO "clipQueue"(overlay_id,clip_id) SELECT id,'own-clip' FROM overlays WHERE owner_id='creator'`);
			await fixture.pool.query(`INSERT INTO playlists(owner_id,name) VALUES('creator','Own playlist')`);
			await fixture.pool.query(`INSERT INTO playlist_clips(playlist_id,clip_id,position,clip_data) SELECT id,'own-clip',0,'{"id":"own-clip"}' FROM playlists WHERE owner_id='creator'`);
			await fixture.pool.query(`INSERT INTO "userSettings"(id) VALUES('creator')`);
			await fixture.pool.query(`INSERT INTO subject(id,"externalId") VALUES('own-subject','owner')`);
			await fixture.pool.query(`INSERT INTO domain(id,name) VALUES('own-domain','clipify.example')`);
			await fixture.pool.query(`INSERT INTO "consentPolicy"(id,version,type,"effectiveDate","isActive") VALUES('own-policy','v1','privacy',$1,true)`, [now]);
			await fixture.pool.query(`INSERT INTO "consentPurpose"(id,code) VALUES('own-purpose','analytics')`);
			await fixture.pool.query(`INSERT INTO "runtimePolicyDecision"(id,"policyId",fingerprint,"matchedBy",model,"dedupeKey") VALUES('own-decision','own-policy','fixture','country','opt-in','export-decision')`);
			await fixture.pool.query(`INSERT INTO consent(id,"subjectId","domainId","policyId","purposeIds","runtimePolicyDecisionId") VALUES('own-consent','own-subject','own-domain','own-policy','["own-purpose",null]','own-decision'),('legacy-consent','own-subject','own-domain',NULL,'null',NULL)`);
			await fixture.pool.query(`INSERT INTO runner_branding_assets(id,owner_id,kind,normalized_mime,size_bytes,width,height,checksum,bytes) VALUES('55a14977-cf49-4338-adbd-9d9d50178b85','creator','logo','image/png',4,1,1,'fixture',$1)`, [Buffer.from([137, 80, 78, 71])]);
		}

		if (mode === "complete" || mode === "unverified-support-email") {
			if (mode === "unverified-support-email") await fixture.pool.query("UPDATE auth.\"user\" SET email_verified=false WHERE id='owner'");
			process.env.CHATWOOT_BASE_URL = "https://support.example.invalid";
			process.env.CHATWOOT_ACCOUNT_ID = "1";
			process.env.CHATWOOT_INBOX_IDS = "1";
			process.env.CHATWOOT_API_TOKEN = "fixture-support-key";
			const originalFetch = globalThis.fetch;
			globalThis.fetch = async (input, init) => {
				const url = new URL(String(input));
				if (url.origin !== "https://support.example.invalid") return originalFetch(input, init);
				const first = url.searchParams.get("page") === "1";
				let data: unknown;
				if (url.pathname.endsWith("/contacts/filter")) data = { payload: first ? [{ id: 7, identifier: "creator", email: "owner@example.invalid", name: "Owner", contact_inboxes: [{ inbox: { id: 1 } }] }] : [] };
				else if (url.pathname.endsWith("/conversations/filter")) data = { payload: first ? [{ inbox_id: 1, id: 19, status: "resolved", created_at: 1700000000, meta: { sender: { id: 7 } } }] : [] };
				else if (url.pathname.endsWith("/messages"))
					data = {
						meta: { contact: { id: 7 } },
						payload: url.searchParams.has("before")
							? []
							: [
									{ id: 30, conversation_id: 19, private: false, message_type: 0, content: "My exported support conversation", created_at: 1700000000 },
									{ id: 31, conversation_id: 19, private: true, message_type: 1, content: "PRIVATE SUPPORT NOTE", created_at: 1700000000 },
								],
					};
				else throw new Error("Unexpected support fixture route");
				return Response.json(data);
			};
		}

		const { collectComprehensiveAccountData } = await import("@/server/account-lifecycle/account-data-export");
		if (mode === "sparse") {
			await fixture.pool.query("DELETE FROM users WHERE id='creator'");
			await fixture.pool.query("DELETE FROM auth.\"user\" WHERE id='owner'");
		}
		const exported = await collectComprehensiveAccountData({ authUserId: "owner", creatorId: "creator", organizationId: "creator-org", ...(mode === "sparse" ? {} : { now }) });
		if (mode === "sparse" || mode === "unverified-support-email") {
			console.log(JSON.stringify(exported));
			return;
		}
		if (mode === "complete") {
			const { createAccountDataArchive } = await import("@/server/account-lifecycle/account-data-archive");
			const { unzipSync, strFromU8 } = await import("fflate");
			const files = unzipSync(await createAccountDataArchive(exported as Record<string, unknown>));
			const manifest = JSON.parse(strFromU8(files["manifest.json"]));
			const profile = JSON.parse(strFromU8(files["account/account.json"])).profile;
			const cache = JSON.parse(strFromU8(files["clips/clips.json"])).cache;
			const credentials = JSON.parse(strFromU8(files["security/security.json"])).providerAccounts;
			const decoded = JSON.parse(strFromU8(files["security/security.json"])).credentials.oauthAccounts;
			const serialized = JSON.stringify(exported);
			console.log(
				JSON.stringify({
					files: Object.keys(files),
					automations: Object.fromEntries(Object.entries(JSON.parse(strFromU8(files["automations/automations.json"])) as Record<string, unknown[]>).map(([key, rows]) => [key, rows.length])),
					hasTableInventory: Object.hasOwn(manifest, "tables"),

					username: profile.username,
					createdAt: profile.createdAt,
					clipIds: cache.map((entry: { key: string }) => entry.key),
					ownCredentialsPresent: Boolean(credentials.find((row: { id: string; accessToken: string }) => row.id === "owner-account")?.accessToken) && decoded.find((row: { accountId: string }) => row.accountId === "owner-account")?.accessToken?.value === "owner-access-token" && serialized.includes("owner-session-token"),
					unavailableCredentialPreserved: decoded.find((row: { accountId: string }) => row.accountId === "legacy-account")?.accessToken?.storedValue === "$ba$unavailable",
					brandingBytes: [...files[JSON.parse(strFromU8(files["runner/runner.json"])).brandingAssets[0].archiveFile]],
					consentPolicyIds: JSON.parse(strFromU8(files["account/account.json"])).privacy.policies.map((row: { id: string }) => row.id),
					foreignDataPresent: ["foreign-access-token", "foreign-session-token", "foreign-private-clip", "Foreign destination", "Foreign server", "Foreign state", "Foreign channel", "Foreign run", "Foreign post", "private-client-secret"].some((value) => serialized.includes(value)),
					registeredClients: JSON.parse(strFromU8(files["connections/connections.json"])).registeredClients.map((entry: { clientId: string }) => entry.clientId),
					notice: strFromU8(files["READ-ME-FIRST.txt"]),
					supportIndex: manifest.contents.find((entry: { name: string }) => entry.name === "Support conversations"),
					manifestPathsExist: manifest.contents.every((source: { file?: string; pointer?: string }) => {
						const { file, pointer } = source as { file?: string; pointer?: string };
						if (!file) return true;
						if (!Object.hasOwn(files, file)) return false;
						const document = JSON.parse(strFromU8(files[file]));
						return (
							!pointer ||
							pointer
								.slice(1)
								.split("/")
								.reduce((value, key) => value?.[key], document) !== undefined
						);
					}),
					supportMessages: JSON.parse(strFromU8(files["support/conversations.json"])).conversations.flatMap((conversation: { messages: Array<{ content: string }> }) => conversation.messages.map((message) => message.content)),
					supportSecretsPresent: serialized.includes("PRIVATE SUPPORT NOTE") || serialized.includes("fixture-support-key"),
				}),
			);
			return;
		}

		const serialized = JSON.stringify(exported);
		const section = (exported as { mcp?: unknown }).mcp ?? null;
		const data = exported as { content: { overlays: unknown[]; playlists: unknown[] }; billing: { subscriptions: unknown[] }; privacy: { subjects: unknown[] } };
		console.log(
			JSON.stringify({
				productOutcomeIncluded: serialized.includes("product:creator_created"),
				foreignOutcomeIncluded: serialized.includes('"targetId":"foreign"'),
				mcp: section,
				resourceCounts: { overlays: data.content.overlays.length, playlists: data.content.playlists.length, subscriptions: data.billing.subscriptions.length, subjects: data.privacy.subjects.length },
				leaksPrivateClientData: serialized.includes("private-client-secret") || serialized.includes("private-client-metadata"),
				leaksForeignGrant: serialized.includes(foreignId),
				ownId,
				now: now.toISOString(),
			}),
		);
	} finally {
		const { dbPool } = await import("@/db/client");
		await dbPool.end();
		await fixture.close();
	}
}
void main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
