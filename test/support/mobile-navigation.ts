import { expect, type Page } from "@playwright/test";

export async function waitForMobileNavigation(page: Page) {
	const sidebar = page.locator('[data-slot="sidebar-mobile"]');
	await expect(sidebar).toBeVisible();
	// The native Sheet mounts offscreen and scrolls into place. Clicking a child
	// meanwhile can scroll it closed again, and Escape is ignored until it has
	// entered. Wait until it rests fully on screen and RAC no longer reports it
	// entering. RAC's data-expanded is not used: it relies on an intersection
	// ratio of exactly 1, which Chromium sometimes never reports for an open sheet.
	const overlay = sidebar.locator('xpath=ancestor::*[@data-slot="sheet-overlay"][1]');
	await expect
		.poll(() =>
			overlay.evaluate(async (node) => {
				const panel = node.querySelector('[data-slot="sidebar-mobile"]')!;
				const onScreen = () => {
					const box = panel.getBoundingClientRect();
					return box.left >= -1 && box.right <= innerWidth + 1;
				};
				const before = panel.getBoundingClientRect().left;
				// Measured twice a moment apart, so a sheet that is still sliding does not count.
				await new Promise((resolve) => setTimeout(resolve, 50));
				return !node.hasAttribute("data-entering") && onScreen() && Math.abs(panel.getBoundingClientRect().left - before) < 1;
			}),
		)
		.toBe(true);
	return sidebar;
}

export async function openMobileNavigation(page: Page) {
	// A menu that is still closing after a page switch is closed again once the switch completes.
	await expect(page.locator('[data-slot="sidebar-mobile"]')).toHaveCount(0);
	await page.getByRole("button", { name: "Toggle navigation", exact: true }).click();
	return waitForMobileNavigation(page);
}
