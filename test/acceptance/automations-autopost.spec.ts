import { randomUUID } from "node:crypto";
import { test, expect } from "../bdd/support/user-tour";
import { seedCreatorLibrary } from "../support/creator-library";

test.use({ actionTimeout: 10000, navigationTimeout: 15000 });

for (const width of [390, 1440])
	for (const theme of ["light", "dark"]) {
		test(`Autopost automation settings and post review at ${width}px in ${theme}`, async ({ page, request, tourWorld }, info) => {
			test.setTimeout(120000);
			await page.setViewportSize({ width, height: 900 });
			await page.emulateMedia({ reducedMotion: "reduce" });
			await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
			const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
			const pool = tourWorld.fixture.pool;
			const automationId = randomUUID();
			const connectionId = randomUUID();
			const destinationId = randomUUID();
			const runId = randomUUID();
			await pool.query("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,$2,false,'{}')", [automationId, creatorId]);
			await pool.query("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name) VALUES($1,$2,'discord','123456789012345678','Test server')", [connectionId, creatorId]);
			await pool.query("INSERT INTO autopost_destinations(id,automation_id,provider,mode,connection_id,target,target_name) VALUES($1,$2,'discord','approve',$3,'223456789012345678','#clips')", [destinationId, automationId, connectionId]);
			await pool.query("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status,candidate_count) VALUES($1,$2,$3,now()-interval '4 hours',now()-interval '1 hour',now()-interval '25 minutes','done',2)", [runId, automationId, creatorId]);
			await pool.query(
				`INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,clippers,rank,title,caption,status,external_url,posted_at) VALUES
				($1,$2,$3,'waiting-clip','Unbelievable clutch','["viewer_one","viewer_two"]',1,'Unbelievable clutch','Clipped by viewer_one','awaiting_approval',NULL,NULL),
				($1,$2,$3,'posted-clip','Funniest fail','["viewer_three"]',2,'Funniest fail','Clipped by viewer_three','posted','https://discord.com/channels/1/2/3',now())`,
				[runId, destinationId, creatorId],
			);

			await page.goto(`${tourWorld.origin}/dashboard/automations`);
			await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reject optional", exact: true }).click()]);
			await expect(page.getByText("Post your best clips after every stream")).toBeVisible();
			await expect(page.getByRole("heading", { name: "Where to post" })).toBeVisible();
			await expect(page.getByText("#clips on Test server")).toBeVisible();
			for (const id of ["tiktok", "instagram"]) await expect(page.locator(`a[href="/dashboard/automations/${id}"]`).filter({ visible: true }).first()).toBeVisible();
			await expect(page.getByRole("tab", { name: "Needs review (1)" })).toHaveAttribute("aria-selected", "true");
			const review = page.getByRole("grid", { name: "Needs review" });
			await expect(review.getByRole("row", { name: /Unbelievable clutch/ })).toBeVisible();
			await expect(page.getByText("Clipped by viewer_one, viewer_two")).toBeVisible();
			await page.getByRole("tab", { name: "Posted (1)" }).click();
			await expect(page.getByText("Funniest fail")).toBeVisible();
			await page.getByRole("tab", { name: "Needs review (1)" }).click();
			await page.screenshot({ path: info.outputPath("automations.png"), fullPage: true });

			// A finished destination does not post until the automation itself is on.
			const destination = page.getByRole("listitem").filter({ hasText: "#clips on Test server" });
			await expect(destination.getByText("Off", { exact: true })).toBeVisible();
			await page.getByRole("button", { name: "Turn on", exact: true }).click();
			await expect(destination.getByText("Active", { exact: true })).toBeVisible();
			await expect(page.getByText("Posting is turned off")).toHaveCount(0);
			expect((await pool.query("SELECT enabled FROM autopost_automations WHERE id=$1", [automationId])).rows[0].enabled).toBe(true);

			const save = page.getByRole("button", { name: "Save", exact: true });
			await expect(save).toBeDisabled();
			await page.getByRole("switch", { name: "Post clips after every stream" }).click({ force: true });
			await save.click();
			await expect(destination.getByText("Off", { exact: true })).toBeVisible();
			await expect(save).toBeDisabled();
			await page.getByRole("switch", { name: "Post clips after every stream" }).click({ force: true });
			await expect(save).toBeEnabled();
			await save.click();
			await expect.poll(async () => (await pool.query("SELECT enabled FROM autopost_automations WHERE id=$1", [automationId])).rows[0].enabled).toBe(true);

			// The finished video can be watched before posting; a clip that is gone says so and can be tried again.
			await page.getByRole("button", { name: "Review and post" }).filter({ visible: true }).click();
			const dialog = page.getByRole("dialog", { name: "Review before posting" });
			await expect(dialog.getByText("Posting to #clips on Test server")).toBeVisible();
			await dialog.getByRole("button", { name: "Watch the video" }).click();
			await expect(dialog.getByRole("alert")).toHaveText("The clip is no longer available on Twitch.");
			await expect(dialog.getByRole("button", { name: "Try again" })).toBeVisible();
			await page.screenshot({ path: info.outputPath("review.png") });
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await expect(dialog).toHaveCount(0);

			await page.getByRole("button", { name: "Don't post" }).filter({ visible: true }).click();
			await expect.poll(async () => (await pool.query("SELECT status FROM autopost_posts WHERE clip_id='waiting-clip'")).rows[0].status).toBe("dismissed");
			await expect(page.getByRole("tab", { name: "Needs review (0)" })).toBeVisible();
			await expect(page.getByText("Nothing waiting for you.")).toBeVisible();
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
			expect(overflow).toBeLessThanOrEqual(0);
			await page.screenshot({ path: info.outputPath("automations-after.png"), fullPage: true });

			// The platform page edits the template with a live preview and keeps it after a reload.
			await page.locator('a[href="/dashboard/automations/discord"]').filter({ hasText: "#clips on Test server", visible: true }).click();
			await expect(page.getByRole("heading", { name: "What your posts look like" })).toBeVisible();
			// Server and personal installs share one menu that works from the keyboard.
			const add = page.getByRole("button", { name: "Add to Discord" });
			await add.focus();
			await page.keyboard.press("Enter");
			await expect(page.getByRole("menuitem", { name: /A server/ })).toBeVisible();
			await expect(page.getByRole("menuitem", { name: /Your account/ })).toHaveAttribute("href", /integration_type=1/);
			await page.screenshot({ path: info.outputPath("discord-add.png") });
			await page.keyboard.press("Escape");
			await expect(add).toBeFocused();
			await page.getByRole("textbox", { name: "Title", exact: true }).fill("New clip: ");
			await page.getByRole("button", { name: "Clip title", exact: true }).click();
			const preview = page.getByRole("figure", { name: "Preview" });
			await expect(preview.getByText(/^New clip: (Unbelievable clutch|Funniest fail)$/)).toBeVisible();
			// Typing @ offers the roles; the chosen one is a single unit in the text.
			await expect(page.getByRole("button", { name: /Ping a role/ })).toBeVisible();
			const caption = page.getByRole("textbox", { name: "Caption", exact: true });
			await expect(caption).toHaveText("Clipped by {clipper} on twitch.tv/{channel}");
			await caption.click();
			await page.keyboard.press("ControlOrMeta+a");
			await page.keyboard.type("Hey @");
			const suggestions = page.getByRole("listbox", { name: "Roles" });
			await expect(suggestions.getByRole("option")).toHaveText(["@Clip Fans", "@Regulars"]);
			await page.screenshot({ path: info.outputPath("discord-roles.png") });
			await page.keyboard.type("reg");
			await expect(suggestions.getByRole("option")).toHaveText(["@Regulars"]);
			await page.keyboard.press("Enter");
			await expect(suggestions).toHaveCount(0);
			await page.keyboard.type("**new** clip:");
			await page.keyboard.press("Enter");
			await page.getByRole("button", { name: "Clipped by", exact: true }).click();
			await page.keyboard.type(" wins");
			await expect(preview.getByText("@Regulars", { exact: true })).toBeVisible();
			await expect(preview.getByText(/\*\*new\*\* clip:\n\S+ wins/)).toBeVisible();
			await page.getByRole("textbox", { name: "Button text" }).fill("See the clip");
			await expect(preview.getByText("See the clip")).toBeVisible();
			await expect(preview.getByText("More clips")).toBeVisible();
			await page.screenshot({ path: info.outputPath("discord.png"), fullPage: true });
			await page.getByRole("button", { name: /Video format/ }).click();
			await page.getByRole("option", { name: "Vertical (9:16)" }).click();
			await page.screenshot({ path: info.outputPath("discord-vertical.png"), fullPage: true });
			await page.getByRole("switch", { name: 'Show a "More clips" button' }).click({ force: true });
			await expect(preview.getByText("More clips")).toHaveCount(0);
			await save.click();
			await expect.poll(async () => (await pool.query("SELECT settings FROM autopost_automations WHERE id=$1", [automationId])).rows[0].settings.templates?.discord).toMatchObject({ title: "New clip: {title}", caption: "Hey <@&423456789012345678> **new** clip:\n{clipper} wins", buttonLabel: "See the clip", moreClips: false, format: "mobile" });
			await page.reload();
			await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("New clip: {title}");
			await expect(caption).toHaveText(/^Hey @Regulars \*\*new\*\* clip:/);

			// Stopping removes the place and its posts, so it asks first.
			await page.getByRole("button", { name: "Stop posting here" }).click();
			const confirm = page.getByRole("dialog", { name: "Stop posting to Discord?" });
			await page.screenshot({ path: info.outputPath("discord-stop.png") });
			await confirm.getByRole("button", { name: "Cancel" }).click();
			expect((await pool.query("SELECT 1 FROM autopost_destinations WHERE id=$1", [destinationId])).rowCount).toBe(1);

			// A connected account that is not posting yet asks for the last step instead of a new setup.
			await pool.query("DELETE FROM autopost_posts WHERE destination_id=$1", [destinationId]);
			await pool.query("DELETE FROM autopost_destinations WHERE id=$1", [destinationId]);
			await page.goto(`${tourWorld.origin}/dashboard/automations`);
			const discord = page.getByRole("listitem").filter({ hasText: "Test server is connected." });
			await expect(discord.getByText("Finish setup", { exact: true })).toBeVisible();
			await page.screenshot({ path: info.outputPath("automations-finish-setup.png"), fullPage: true });
			expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		});
	}

for (const [width, theme] of [
	[390, "dark"],
	[1440, "light"],
] as const)
	test(`TikTok review asks for the visibility at ${width}px in ${theme}`, async ({ page, request, tourWorld }, info) => {
		test.setTimeout(90000);
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
		const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
		const pool = tourWorld.fixture.pool;
		const [automationId, connectionId, destinationId, runId, accountId] = Array.from({ length: 5 }, () => randomUUID());
		const person = (await pool.query("SELECT m.user_id FROM auth.member m JOIN creator_accounts a ON a.organization_id=m.organization_id WHERE a.creator_id=$1 LIMIT 1", [creatorId])).rows[0].user_id;
		await pool.query("INSERT INTO auth.account(id,account_id,provider_id,user_id,access_token,access_token_expires_at,updated_at) VALUES($1,'open-id','tiktok',$2,'isolated-tiktok-token',now()+interval '1 day',now())", [accountId, person]);
		await pool.query("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,$2,true,'{}')", [automationId, creatorId]);
		await pool.query("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name,auth_account_id) VALUES($1,$2,'tiktok','open-id','Fixture Tok',$3)", [connectionId, creatorId, accountId]);
		await pool.query("INSERT INTO autopost_destinations(id,automation_id,provider,mode,connection_id) VALUES($1,$2,'tiktok','approve',$3)", [destinationId, automationId, connectionId]);
		await pool.query("INSERT INTO autopost_runs(id,automation_id,creator_id,stream_started_at,stream_ended_at,due_at,status,candidate_count) VALUES($1,$2,$3,now()-interval '4 hours',now()-interval '1 hour',now()-interval '25 minutes','done',1)", [runId, automationId, creatorId]);
		await pool.query("INSERT INTO autopost_posts(run_id,destination_id,creator_id,clip_id,clip_title,clippers,rank,title,caption,status) VALUES($1,$2,$3,'waiting-clip','Unbelievable clutch','[]',1,'','Unbelievable clutch','awaiting_approval')", [runId, destinationId, creatorId]);

		await page.goto(`${tourWorld.origin}/dashboard/automations`);
		await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reject optional", exact: true }).click()]);
		await page.getByRole("button", { name: "Review and post" }).filter({ visible: true }).click();
		const dialog = page.getByRole("dialog", { name: "Review before posting" });
		await expect(dialog.getByText("Posting to Fixture Tok on TikTok")).toBeVisible();
		// Nothing is chosen in advance, and the list opens from the keyboard.
		const visibility = dialog.getByRole("button", { name: /Who can view this video/ });
		await expect(visibility).toContainText("Choose who can view this video");
		await expect(dialog.getByRole("button", { name: "Post", exact: true })).toBeDisabled();
		await expect(dialog.getByRole("switch", { name: "Allow Duet" })).toBeDisabled();
		await visibility.focus();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("option")).toHaveText(["Everyone", "Friends", "Only me"]);
		await page.screenshot({ path: info.outputPath("tiktok-visibility.png"), animations: "disabled" });
		await page.getByRole("option", { name: "Only me" }).click();
		await expect(visibility).toContainText("Only me");
		await expect(visibility).toBeFocused();
		// Branded content cannot be private, so that choice is taken back.
		await dialog.getByRole("switch", { name: "Disclose video content" }).click({ force: true });
		await dialog.getByRole("checkbox", { name: "Branded content" }).click({ force: true });
		await expect(visibility).toContainText("Choose who can view this video");
		await expect(dialog.getByText("Branded content visibility cannot be set to private.")).toBeVisible();
		await visibility.click();
		await expect(page.getByRole("option", { name: "Only me" })).toBeDisabled();
		await page.getByRole("option", { name: "Friends" }).click();
		await expect(page.getByRole("listbox")).toHaveCount(0);
		await dialog.getByRole("checkbox", { name: /By posting, you agree/ }).click({ force: true });
		await page.screenshot({ path: info.outputPath("tiktok-review.png"), animations: "disabled" });
		await dialog.getByRole("button", { name: "Post", exact: true }).click();
		await expect(dialog).toHaveCount(0);
		const post = (await pool.query("SELECT status,options FROM autopost_posts WHERE clip_id='waiting-clip'")).rows[0];
		expect(post).toMatchObject({ status: "queued", options: { privacyLevel: "MUTUAL_FOLLOW_FRIENDS", disableComment: true, disableDuet: true, disableStitch: true, brandContent: true, brandOrganic: false } });
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
	});

for (const [width, theme] of [
	[390, "light"],
	[1440, "dark"],
] as const)
	test(`Instagram posts on its own or after a review at ${width}px in ${theme}`, async ({ page, request, tourWorld }, info) => {
		test.setTimeout(90000);
		await page.setViewportSize({ width, height: 900 });
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
		const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
		const pool = tourWorld.fixture.pool;
		const [automationId, connectionId] = [randomUUID(), randomUUID()];
		await pool.query("INSERT INTO autopost_automations(id,creator_id,enabled,settings) VALUES($1,$2,true,'{}')", [automationId, creatorId]);
		await page.goto(`${tourWorld.origin}/dashboard/automations/instagram`);
		await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Reject optional", exact: true }).click()]);
		await expect(page.getByRole("button", { name: "Connect Instagram" })).toBeVisible();
		await page.screenshot({ path: info.outputPath("instagram-connect.png"), fullPage: true, animations: "disabled" });
		await pool.query("INSERT INTO autopost_connections(id,owner_id,provider,external_id,name) VALUES($1,$2,'instagram','17841400000000001','@fixture')", [connectionId, creatorId]);
		await page.reload();
		await page.getByRole("button", { name: "Post here" }).click();
		await expect.poll(async () => (await pool.query("SELECT connection_id FROM autopost_destinations WHERE automation_id=$1 AND provider='instagram'", [automationId])).rows[0]?.connection_id).toBe(connectionId);
		await expect(page.getByRole("button", { name: "Stop posting here" })).toBeVisible();
		await page.screenshot({ path: info.outputPath("instagram.png"), fullPage: true, animations: "disabled" });
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
	});
