import { devices } from "@playwright/test";
import { test, expect } from "../bdd/support/user-tour";
import { seedCreatorLibrary } from "../support/creator-library";
import { captureInTheme } from "../support/theme";
import { CLIPPED_YEAR } from "../../src/app/lib/clipped/recap";
import { createSampleClips } from "../support/clipped-sample";

test("The creator's votes follow them to their phone, and their team waits for the public recap", async ({ page, request, browser, tourWorld }, info) => {
	test.setTimeout(120000);
	const { creatorId } = await seedCreatorLibrary({ page, request, tourWorld });
	const pool = tourWorld.fixture.pool;
	const clips = createSampleClips(CLIPPED_YEAR).map((clip) => ({
		key: `clip:${creatorId}:${clip.id}`,
		value: JSON.stringify({
			clip: {
				id: clip.id,
				title: clip.title,
				url: `https://clips.twitch.tv/${clip.id}`,
				embed_url: `https://clips.twitch.tv/embed?clip=${clip.id}`,
				broadcaster_id: creatorId,
				broadcaster_name: "Browser creator",
				creator_id: clip.clipperId,
				creator_name: clip.clipperName,
				view_count: clip.views,
				duration: clip.duration,
				created_at: clip.createdAt,
				thumbnail_url: "https://static-cdn.jtvnw.net/clip-library-fixture.png",
				game_id: clip.gameId ?? "",
				video_id: clip.videoId ?? "",
				vod_offset: clip.vodOffset,
				language: "en",
				is_featured: false,
			},
			lastValidatedAt: new Date().toISOString(),
		}),
	}));
	await pool.query(`INSERT INTO "twitchCache"(type,key,value) SELECT 'clip', item->>'key', item->>'value' FROM jsonb_array_elements($1::jsonb) item ON CONFLICT DO NOTHING`, [JSON.stringify(clips)]);
	await pool.query(`INSERT INTO "twitchCache"(type,key,value) VALUES ('clip',$1,$2)`, [`clip-sync:${creatorId}`, JSON.stringify({ backfillComplete: true, lastIncrementalSyncAt: new Date().toISOString() })]);
	const open = (target = page) => target.goto(`${tourWorld.origin}/recap#roles`);
	const locked = { name: "Your votes are locked in" };

	await open();
	await page.getByRole("button", { name: "Reject optional", exact: true }).click();
	await expect(page.getByRole("heading", { name: "Who wins your awards?" })).toBeVisible();
	await page
		.getByRole("button", { name: /No vote yet$/ })
		.first()
		.click();
	await page.getByRole("menuitemradio").first().click();
	await expect(page.getByText(/^1 of \d+ voted$/)).toBeVisible();

	// Nothing is lost when saving fails.
	await page.getByRole("button", { name: "Lock in" }).click();
	const dialog = page.getByRole("dialog", { name: "Lock in your votes?" });
	await page.route("**/recap", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
	await dialog.getByRole("button", { name: "Lock in" }).click();
	await expect(dialog.getByRole("alert")).toHaveText("That didn't save. Try again or reload the page, your votes will still be here.");
	for (const theme of ["light", "dark"] as const) await captureInTheme(page, info, theme, "save-failed");
	await page.unroute("**/recap");
	await dialog.getByRole("button", { name: "Lock in" }).click();
	await expect(dialog).not.toBeVisible();
	expect((await pool.query("SELECT state FROM user_content_states WHERE user_id=$1 AND content_key=$2", [creatorId, `clipped-votes:${CLIPPED_YEAR}`])).rows).toHaveLength(1);

	const phone = await browser.newContext({ ...devices["Pixel 7"], storageState: { cookies: await page.context().cookies(), origins: [] } });
	try {
		const mobile = await phone.newPage();
		await open(mobile);
		await expect(mobile.getByRole("heading", locked)).toBeVisible();
		await expect(mobile.getByText(/^You voted on 1 of \d+ awards\.$/)).toBeVisible();
		await captureInTheme(mobile, info, "light", "phone");

		// The same login as a team member, with every permission a team role can have.
		await pool.query("UPDATE auth.member SET role='admin' WHERE organization_id=$1", [tourWorld.owner!.creatorOrganizationId]);
		await mobile.reload();
		await expect(mobile.getByRole("heading", { name: /recap is still private$/ })).toBeVisible();
		await expect(mobile.getByText(/awards/)).toHaveCount(0);
		for (const theme of ["light", "dark"] as const) await captureInTheme(mobile, info, theme, "team-phone");
	} finally {
		await phone.close();
	}
	await page.goto(`${tourWorld.origin}/recap`);
	await expect(page.getByRole("heading", { name: /recap is still private$/ })).toBeVisible();
	await captureInTheme(page, info, "light", "team-desktop");
	await page.getByRole("link", { name: "Back to dashboard" }).click();
	await expect(page.getByRole("navigation", { name: "Quick access", exact: true })).toBeVisible();
	await expect(page.getByRole("link", { name: "Watch your recap" })).toHaveCount(0);
});
