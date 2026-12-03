import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as schema from "@/db/auth-schema";
import * as domain from "@/db/schema";
import { Plan, Role } from "@types";
import { createMcpPlugins } from "@/auth/mcp-options";
import { STANDARD_ROLES } from "@/auth/permissions";
import { createMcpPostgresFixture } from "./postgres";

/**
 * Connected-app member access against a real database: real Clipify accounts,
 * a creator organization with team roles, a provisioned connected app with its
 * linked sign-in client, and real sign-ins through the OAuth provider.
 */
async function main() {
	const fixture = await createMcpPostgresFixture();
	const origin = "http://127.0.0.1:3109";
	Object.assign(process.env, { DATABASE_URL: fixture.url, APP_ENV: "test", DISABLE_BACKGROUND_JOBS: "true", NEXT_PUBLIC_BASE_URL: origin, RATE_LIMIT_HASH_SECRET: "isolated-member-access-budget-32chars" });
	try {
		const { providerGrantOptions } = await import("@/server/mcp/grants");
		const auth = betterAuth({ baseURL: origin, secret: "isolated-member-access-secret-32chars!", database: drizzleAdapter(fixture.db, { provider: "pg", schema }), emailAndPassword: { enabled: true }, plugins: createMcpPlugins({ origin, options: providerGrantOptions }) });
		const request = (path: string, init?: RequestInit) => auth.handler(new Request(origin + "/api/auth" + path, init));

		async function account(name: string) {
			const signup = await auth.api.signUpEmail({ body: { name, email: `${name}@example.invalid`, password: "controlled-member-password-12345" }, asResponse: true });
			const body = await signup.json();
			assert.ok(body.user?.id, JSON.stringify(body));
			const cookie = signup.headers
				.getSetCookie()
				.map((value) => value.split(";")[0])
				.join("; ");
			return { id: body.user.id as string, cookie };
		}
		const [owner, manager, analyst, outsider, stranger, admin] = await Promise.all(["owner", "manager", "analyst", "outsider", "stranger", "admin"].map(account));

		// The creator: an organization with its owner and two team members.
		const creatorId = "41245072";
		const organizationId = `creator:${creatorId}`;
		await fixture.db.insert(domain.usersTable).values({ id: creatorId, email: "creator@example.invalid", username: "creator", avatar: "", role: Role.User, plan: Plan.Pro });
		await fixture.db.insert(schema.organization).values({ id: organizationId, name: "creator", slug: `creator-${creatorId}`, createdAt: new Date(), metadata: JSON.stringify({ kind: "creator" }) });
		await fixture.db.insert(domain.creatorAccountsTable).values({ organizationId, creatorId });
		await fixture.db.insert(schema.member).values([
			{ id: randomUUID(), organizationId, userId: owner.id, role: "owner", createdAt: new Date() },
			{ id: randomUUID(), organizationId, userId: manager.id, role: "content-manager", createdAt: new Date() },
			{ id: randomUUID(), organizationId, userId: analyst.id, role: "analyst", createdAt: new Date() },
		]);

		// A Clipify admin: their own linked creator account has the Admin role.
		const adminCreatorId = "50000001";
		await fixture.db.insert(domain.usersTable).values({ id: adminCreatorId, email: "admin-creator@example.invalid", username: "clipifyadmin", avatar: "", role: Role.Admin, plan: Plan.Free });
		await fixture.db.insert(schema.organization).values({ id: `creator:${adminCreatorId}`, name: "clipifyadmin", slug: `creator-${adminCreatorId}`, createdAt: new Date(), metadata: JSON.stringify({ kind: "creator" }) });
		await fixture.db.insert(domain.creatorAccountsTable).values({ organizationId: `creator:${adminCreatorId}`, creatorId: adminCreatorId });
		await fixture.db.insert(domain.creatorIdentityLinksTable).values({ creatorId: adminCreatorId, authUserId: admin.id, source: "twitch_onboarding" });

		// A provisioned connected app: a machine client linked to its sign-in client.
		const appClientId = "awards-app";
		const identityClientId = "awards-sign-in";
		const callback = "http://127.0.0.1:49999/api/auth/callback/clipify";
		await fixture.db.insert(schema.oauthClient).values([
			{ id: randomUUID(), clientId: appClientId, name: "Awards", redirectUris: [], scopes: ["creator:read"], clientCredentialsScopes: ["creator:read"], grantTypes: ["client_credentials"], responseTypes: [], tokenEndpointAuthMethod: "client_secret_basic", metadata: { connectedAppIdentityClientId: identityClientId } },
			{ id: randomUUID(), clientId: identityClientId, name: "Awards sign-in", redirectUris: [callback], scopes: ["openid", "profile", "email"], clientCredentialsScopes: [], grantTypes: ["authorization_code"], responseTypes: ["code"], tokenEndpointAuthMethod: "none", requirePKCE: true },
		]);
		const [grant] = await fixture.db
			.insert(domain.connectedAppGrantsTable)
			.values({ clientId: appClientId, creatorId, operations: ["search_clips"], expiresAt: new Date(Date.now() + 86400000) })
			.returning();

		// Real sign-ins to the app through its sign-in client (not the stranger).
		// Provisioned sign-in clients do not skip consent: Clipify's consent
		// bridge approves the identity-only request, as for Babbler Awards.
		const { approveMcpConsent } = await import("@/server/mcp/grants");
		async function signIn(user: { cookie: string }) {
			const verifier = `member-access-pkce-${randomUUID()}-${randomUUID()}`;
			const resource = origin + "/api/auth/oauth2/userinfo";
			const query = new URLSearchParams({ client_id: identityClientId, redirect_uri: callback, response_type: "code", scope: "openid profile email", resource, state: "s", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
			const authorization = await request("/oauth2/authorize?" + query, { headers: { Cookie: user.cookie } });
			const location =
				authorization.headers.get("location") ??
				(
					await authorization
						.clone()
						.json()
						.catch(() => ({}))
				).url;
			assert.ok(location, `authorize ${authorization.status}`);
			const consentPage = new URL(location, origin);
			assert.equal(consentPage.pathname, "/auth/mcp/consent");
			const approved = await approveMcpConsent({ auth, origin, headers: new Headers({ origin, cookie: user.cookie, "Content-Type": "application/json" }), oauthQuery: consentPage.searchParams.toString(), accept: true, scopes: [], creators: [] });
			const approvedBody = await approved.json();
			assert.equal(approved.status, 200, JSON.stringify(approvedBody));
			const code = new URL(approvedBody.url).searchParams.get("code");
			assert.ok(code, approvedBody.url);
			const token = await request("/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: identityClientId, redirect_uri: callback, code, code_verifier: verifier, resource }) });
			assert.equal(token.status, 200, await token.clone().text());
		}
		await Promise.all([owner, manager, analyst, outsider, admin].map(signIn));

		// The same path the gateway takes for get_member_access.
		const { withConnectedAppGrant } = await import("@/server/connected-apps/storage");
		const { readConnectedMemberAccess } = await import("@/server/connected-apps/member-access");
		const check = (subject: string) => withConnectedAppGrant({ clientId: appClientId, creatorId, operation: "get_member_access" }, () => readConnectedMemberAccess(appClientId, creatorId, subject));
		const code = (promise: Promise<unknown>) =>
			promise.then(
				() => "allowed",
				(error: { code?: string }) => error.code ?? String(error),
			);

		const ownerAccess = await check(owner.id);
		assert.equal(ownerAccess.accessPath, "owner");
		assert.deepEqual([...ownerAccess.permissions].sort(), [...STANDARD_ROLES.owner].sort());
		const managerAccess = await check(manager.id);
		assert.equal(managerAccess.accessPath, "direct");
		assert.deepEqual([...managerAccess.permissions].sort(), [...STANDARD_ROLES.contentManager].sort());
		const analystAccess = await check(analyst.id);
		assert.deepEqual([...analystAccess.permissions].sort(), [...STANDARD_ROLES.analyst].sort());
		// Signed in to the app, but not on the creator's team.
		assert.deepEqual(await check(outsider.id), { creatorId, subject: outsider.id, accessPath: null, permissions: [] });
		// Never signed in to this app: the app may not ask about them.
		assert.equal(await code(check(stranger.id)), "SUBJECT_NOT_SIGNED_IN");

		// A Clipify admin holds every permission without being on the team.
		const adminAccess = await check(admin.id);
		assert.equal(adminAccess.accessPath, "admin");
		assert.deepEqual([...adminAccess.permissions].sort(), [...STANDARD_ROLES.owner].sort());

		// Team members count only while the creator has Pro; the owner always does.
		await fixture.db.update(domain.usersTable).set({ plan: Plan.Free }).where(eq(domain.usersTable.id, creatorId));
		const freeOwner = await check(owner.id);
		assert.equal(freeOwner.accessPath, "owner");
		assert.ok(freeOwner.permissions.length > 0);
		assert.deepEqual(await check(manager.id), { creatorId, subject: manager.id, accessPath: null, permissions: [] });
		assert.equal((await check(admin.id)).accessPath, "admin");
		// A disabled admin account loses it.
		await fixture.db.update(domain.usersTable).set({ disabled: true }).where(eq(domain.usersTable.id, adminCreatorId));
		assert.deepEqual(await check(admin.id), { creatorId, subject: admin.id, accessPath: null, permissions: [] });

		// Another creator: the app's grant does not cover it.
		assert.equal(await code(withConnectedAppGrant({ clientId: appClientId, creatorId: "99999999", operation: "get_member_access" }, () => readConnectedMemberAccess(appClientId, "99999999", owner.id))), "ACCESS_DENIED");
		// A revoked grant answers nothing.
		await fixture.db.update(domain.connectedAppGrantsTable).set({ revokedAt: new Date() }).where(eq(domain.connectedAppGrantsTable.id, grant.id));
		assert.equal(await code(check(owner.id)), "ACCESS_DENIED");

		console.log(JSON.stringify({ owner: true, teamRoles: true, outsider: true, strangerRefused: true, admin: true, proRule: true, otherCreatorRefused: true, revokedRefused: true }));
	} finally {
		await (await import("@/db/client")).dbPool.end();
		await fixture.close();
	}
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
