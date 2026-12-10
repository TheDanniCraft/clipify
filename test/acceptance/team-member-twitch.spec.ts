import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Pool } from "pg";
import { createAuthenticatedFixture, type AuthFixture } from "../atdd/support/auth-engine-rewrite";
import { browserDatabaseUrl } from "../support/mcp/browser-database.cjs";
import { openMobileNavigation } from "../support/mobile-navigation";
import { captureInTheme } from "../support/theme";

let owner: AuthFixture | undefined;

test.afterEach(async ({ page, request }) => {
	if (!page.isClosed()) await page.close();
	if (!owner) return;
	const { authUserId, creatorId, creatorOrganizationId, agencyOrganizationId } = owner.fixture;
	owner = undefined;
	const response = await request.delete("/api/test/auth-fixture", { headers: { Authorization: "Bearer clipify-playwright-auth-fixture" }, data: { authUserId, creatorId, organizationIds: [creatorOrganizationId, agencyOrganizationId] } });
	expect(response.status()).toBe(204);
});

const rejectOptional = (page: Page) => Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reject optional", exact: true }).click()]);

async function capture(page: Page, info: TestInfo, name: string) {
	for (const width of [1440, 390]) {
		await page.setViewportSize({ width, height: 960 });
		for (const theme of ["light", "dark"] as const) await captureInTheme(page, info, theme, `${name}-${width}`);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	}
}

/** Sends the browser straight back, as Clipify's callback does after Twitch, with the given outcome. */
async function answerTwitch(page: Page, path: string, answer: { error?: string }) {
	const requests: { callbackURL: string; errorCallbackURL: string; additionalData?: unknown; additionalParams?: unknown }[] = [];
	await page.route(`**/api/auth/${path}`, async (route) => {
		const body = route.request().postDataJSON();
		requests.push(body);
		const url = new URL(answer.error ? body.errorCallbackURL : body.callbackURL, route.request().url());
		if (answer.error) url.searchParams.set("error", answer.error);
		await route.fulfill({ json: { url: url.href, redirect: true } });
	});
	return requests;
}

test("a team member finds their sign-in from the login page and is told how to start using Twitch", async ({ page }, info) => {
	await page.goto("/login?returnUrl=%2Fdashboard%2Fplaylists");
	await rejectOptional(page);
	const teamLink = page.getByRole("link", { name: "Team member? Sign in here", exact: true });
	await teamLink.focus();
	await expect(teamLink).toBeFocused();
	await capture(page, info, "login");
	await teamLink.press("Enter");
	await expect(page).toHaveURL("/login/editor?returnUrl=%2Fdashboard%2Fplaylists");
	await expect(page.getByText("Sign in as a team member", { exact: true })).toBeVisible();
	await expect(page.locator("main")).not.toContainText(/editor/i);
	await capture(page, info, "team-member");

	const requests = await answerTwitch(page, "sign-in/social", { error: "account_not_linked" });
	await page.getByRole("button", { name: "Continue with Twitch", exact: true }).click();
	await expect(page.getByRole("alert").filter({ hasText: "This email is already in use" })).toContainText("Sign in with your email, then connect Twitch in settings. Not your email? Change it on Twitch.");
	await expect(page).toHaveURL("/login/editor?returnUrl=%2Fdashboard%2Fplaylists&error=account_not_linked");
	expect(requests).toEqual([expect.objectContaining({ callbackURL: "/login/editor?returnUrl=%2Fdashboard%2Fplaylists&signedIn=twitch", errorCallbackURL: "/login/editor?returnUrl=%2Fdashboard%2Fplaylists" })]);
	await expect(page.getByRole("textbox", { name: "Email address" })).toHaveValue("");
	await capture(page, info, "team-member-email-login-exists");
	await page.getByRole("link", { name: "Creator? Sign in with Twitch" }).click();
	await expect(page).toHaveURL("/login?returnUrl=%2Fdashboard%2Fplaylists");
});

test("an invitation offers Twitch and explains a different email", async ({ page, context, request }, info) => {
	const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
	try {
		owner = await createAuthenticatedFixture(request, context);
		await context.clearCookies();
		const id = randomUUID();
		await pool.query("INSERT INTO auth.invitation(id, organization_id, email, role, status, expires_at, created_at, inviter_id) VALUES($1, $2, 'invited.member@example.invalid', 'operations', 'pending', now() + interval '1 day', now(), $3)", [id, owner.fixture.creatorOrganizationId, owner.fixture.authUserId]);
		await page.goto(`/accept-invitation?invitationId=${id}`);
		await rejectOptional(page);
		await expect(page.getByRole("button", { name: "Send sign-in code" })).toBeVisible();
		await capture(page, info, "invitation");
		const requests = await answerTwitch(page, "sign-in/social", { error: "invitation_email_mismatch" });
		await page.getByRole("button", { name: "Continue with Twitch", exact: true }).click();
		await expect(page.getByRole("alert").filter({ hasText: "This Twitch account uses a different email" })).toContainText("The invitation was sent to in••••••••••••@example.invalid");
		await expect(page.locator("main")).not.toContainText("invited.member@example.invalid");
		expect(requests[0].additionalData).toEqual({ invitationId: id });
		await capture(page, info, "invitation-different-email");
	} finally {
		await pool.end();
	}
});

test("an agency member connects Twitch from the sidebar after reading what it does", async ({ page, context, request }, info) => {
	test.setTimeout(120_000);
	const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
	try {
		owner = await createAuthenticatedFixture(request, context, { activeContext: "agency" });
		// Someone who only belongs to the agency: no creator account and an email-only login.
		await pool.query("DELETE FROM creator_identity_links WHERE auth_user_id = $1", [owner.fixture.authUserId]);
		await page.goto("/dashboard/agency");
		await rejectOptional(page);
		await page.setViewportSize({ width: 390, height: 960 });
		await openMobileNavigation(page);
		await expect(page.getByRole("button", { name: "Sign-in & security", exact: true })).toBeVisible();
		await captureInTheme(page, info, "light", "mobile-sidebar");
		await page.getByRole("button", { name: "Sign-in & security", exact: true }).click();
		await expect(page).toHaveURL("/dashboard/settings/security");
		await expect(page.getByRole("button", { name: "Log out", exact: true })).toHaveCount(0);
		const connect = page.getByRole("button", { name: "Connect Twitch", exact: true });
		await expect(connect).toBeVisible();
		await capture(page, info, "security");

		await connect.focus();
		await page.keyboard.press("Enter");
		const confirmation = page.getByRole("dialog", { name: "Connect Twitch?" });
		for (const text of ["Your Pro trial starts right away.", "You get a public creator page with your Twitch name.", "Product emails are switched on. You can unsubscribe anytime.", "Already use Clipify with this Twitch account? Your channel and settings come with you.", "This Twitch account can't be disconnected afterwards."]) await expect(confirmation.getByText(text, { exact: true })).toBeVisible();
		await capture(page, info, "connect-confirmation");
		await page.keyboard.press("Escape");
		await expect(confirmation).toBeHidden();

		const answer: { error?: string } = { error: "account_already_linked_to_different_user" };
		const requests = await answerTwitch(page, "link-social", answer);
		await connect.click();
		await confirmation.getByRole("button", { name: "Connect Twitch", exact: true }).click();
		await expect(page.getByRole("alert").filter({ hasText: "This Twitch account can't be connected" })).toContainText("It already has its own email on Clipify. Sign in with that email instead.");
		await expect(page).toHaveURL("/dashboard/settings/security");
		expect(requests[0].additionalParams).toEqual({ force_verify: "true" });
		await capture(page, info, "connect-account-in-use");

		answer.error = undefined;
		await pool.query("INSERT INTO auth.account(id, account_id, provider_id, user_id, created_at, updated_at) VALUES($1, '4711', 'twitch', $2, now(), now())", [randomUUID(), owner.fixture.authUserId]);
		await connect.click();
		await confirmation.getByRole("button", { name: "Connect Twitch", exact: true }).click();
		await expect(page.getByText("You can sign in with Twitch.", { exact: true })).toBeVisible();
		await expect(page.getByText("Twitch connected", { exact: true })).toBeVisible();
		await expect(connect).toBeHidden();
		await capture(page, info, "connected");
	} finally {
		await pool.end();
	}
});

test("a creator takes over a changed Twitch email after confirming the current one", async ({ page, context, request }, info) => {
	test.setTimeout(120_000);
	const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
	try {
		owner = await createAuthenticatedFixture(request, context, { withProviderCredentials: true });
		await page.goto("/dashboard/settings/security");
		await rejectOptional(page);
		const refresh = page.getByRole("button", { name: "Refresh from Twitch", exact: true });
		await expect(refresh).toBeVisible();
		await expect(page.getByRole("button", { name: "Change email", exact: true })).toBeVisible();
		await capture(page, info, "email");

		const answer: { error?: string } = { error: "email_in_use" };
		const requests = await answerTwitch(page, "link-social", answer);
		const dialog = page.getByRole("dialog", { name: "Use your Twitch email?" });
		async function confirmAndContinue(screenshots = false) {
			await refresh.focus();
			await page.keyboard.press("Enter");
			if (screenshots) await capture(page, info, "email-refresh");
			await dialog.getByRole("button", { name: "Send code", exact: true }).click();
			await expect(dialog.getByRole("textbox")).toBeVisible();
			// The delivered code is only stored hashed, so this replaces it with a known one.
			const stored = await pool.query("UPDATE auth.verification SET value = $1 WHERE identifier = (SELECT 'email-verification-otp-' || email FROM auth.\"user\" WHERE id = $2)", [`${createHash("sha256").update("123456").digest("base64url")}:0`, owner!.fixture.authUserId]);
			expect(stored.rowCount).toBe(1);
			if (screenshots) {
				await dialog.getByRole("textbox").fill("000000");
				await dialog.getByRole("button", { name: "Continue to Twitch", exact: true }).click();
				await expect(dialog.getByRole("alert")).toContainText("That code did not work");
				await capture(page, info, "email-refresh-wrong-code");
				expect(requests).toEqual([]);
			}
			await dialog.getByRole("textbox").fill("123456");
			await dialog.getByRole("button", { name: "Continue to Twitch", exact: true }).click();
		}
		await confirmAndContinue(true);
		await expect(page.getByRole("alert").filter({ hasText: "Your email was not changed" })).toContainText("Another Clipify login already uses");
		expect(requests[0]).toMatchObject({ additionalData: { emailRefresh: true }, additionalParams: { force_verify: "true" } });
		await capture(page, info, "email-in-use");

		answer.error = undefined;
		await confirmAndContinue();
		await expect(page.getByText("Email updated", { exact: true })).toBeVisible();
		await expect(page).toHaveURL("/dashboard/settings/security");
	} finally {
		await pool.end();
	}
});
