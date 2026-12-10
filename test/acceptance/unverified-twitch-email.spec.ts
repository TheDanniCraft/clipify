import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Pool } from "pg";
import { createAuthenticatedFixture, type AuthFixture } from "../atdd/support/auth-engine-rewrite";
import { browserDatabaseUrl } from "../support/mcp/browser-database.cjs";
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

/** Turns the fixture into a creator who only signs in with Twitch and whose reported email nobody confirmed. */
async function makeTwitchOnly(pool: Pool, fixture: AuthFixture["fixture"]) {
	const email = `reported.${randomUUID()}@example.invalid`;
	await pool.query('UPDATE auth."user" SET email = $2, email_verified = false WHERE id = $1', [fixture.authUserId, `twitch-${fixture.authUserId}@unconfirmed.invalid`]);
	await pool.query("UPDATE users SET email = $2, email_unconfirmed = true WHERE id = $1", [fixture.creatorId, email]);
	return email;
}

test("a Twitch account whose email someone proved is told how to get back in", async ({ page }, info) => {
	await page.goto("/login?error=account_not_linked");
	await rejectOptional(page);
	const note = page.getByRole("alert").filter({ hasText: "This email is already in use" });
	await expect(note).toContainText("Sign in with your email, then connect Twitch in settings. Not your email? Change it on Twitch.");
	await capture(page, info, "email-in-use");
	await note.getByRole("link", { name: "Sign in with email" }).click();
	await expect(page).toHaveURL("/login/editor");
});

test("a creator without a confirmed email confirms one in settings", async ({ page, context, request }, info) => {
	test.setTimeout(120_000);
	const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
	try {
		owner = await createAuthenticatedFixture(request, context);
		const email = await makeTwitchOnly(pool, owner.fixture);
		await page.goto("/dashboard/settings/security");
		await rejectOptional(page);
		await expect(page.getByText(email, { exact: true })).toBeVisible();
		await expect(page.getByText("Not confirmed", { exact: true })).toBeVisible();
		await expect(page.getByText("Confirm your email before you add a passkey.", { exact: true })).toBeVisible();
		await expect(page.locator("main")).not.toContainText("unconfirmed.invalid");
		await capture(page, info, "security-unconfirmed");

		const open = page.getByRole("button", { name: "Confirm email", exact: true }).first();
		await open.focus();
		await page.keyboard.press("Enter");
		const dialog = page.getByRole("dialog", { name: "Confirm your email" });
		await expect(dialog.getByRole("textbox", { name: "Email address" })).toHaveValue(email);
		await capture(page, info, "confirm-email");
		await dialog.getByRole("button", { name: "Send code", exact: true }).click();
		await expect(dialog.getByText(`Enter the code we sent to ${email}.`)).toBeVisible();
		// The delivered code is only stored hashed, so this replaces it with a known one.
		const id = owner.fixture.authUserId;
		const stored = await pool.query("UPDATE auth.verification SET value = $2 WHERE identifier = $1", [`confirm-email:${id}`, JSON.stringify({ email, hash: createHash("sha256").update(`${id}:123456`).digest("hex"), attempts: 0 })]);
		expect(stored.rowCount).toBe(1);
		await dialog.getByRole("textbox").fill("000000");
		await dialog.getByRole("button", { name: "Confirm email", exact: true }).click();
		await expect(dialog.getByRole("alert")).toContainText("That code is not right");
		await capture(page, info, "confirm-email-wrong-code");
		await dialog.getByRole("textbox").fill("123456");
		await dialog.getByRole("button", { name: "Confirm email", exact: true }).click();
		await expect(page.getByText("Email confirmed", { exact: true })).toBeVisible();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole("button", { name: "Change email", exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "Manage passkeys", exact: true })).toBeVisible();
		await capture(page, info, "security-confirmed");
	} finally {
		await pool.end();
	}
});

test("checkout asks a creator without a confirmed email to confirm it first", async ({ page, context, request }, info) => {
	const pool = new Pool({ connectionString: browserDatabaseUrl(), max: 1 });
	try {
		owner = await createAuthenticatedFixture(request, context);
		await makeTwitchOnly(pool, owner.fixture);
		// The dialog opens right away, so the cookie choice is made before.
		await page.goto("/login/editor");
		await rejectOptional(page);
		await page.goto("/dashboard/settings/security?confirmEmail=checkout");
		const dialog = page.getByRole("dialog", { name: "Confirm your email first" });
		await expect(dialog.getByText("We'll send your receipts there.")).toBeVisible();
		await expect(page).toHaveURL("/dashboard/settings/security");
		await capture(page, info, "checkout-confirm-email");
	} finally {
		await pool.end();
	}
});
