import { expect, type Page } from "@playwright/test";

export async function waitForMobileNavigation(page: Page) {
	const sidebar = page.locator('[data-slot="sidebar-mobile"]');
	await expect(sidebar).toBeVisible();
	// The native Sheet mounts offscreen and scrolls into place. Clicking a child
	// meanwhile can scroll it closed again, and Escape is ignored until it has
	// entered. Both use RAC's public state: expanded alone is set before that.
	const overlay = sidebar.locator('xpath=ancestor::*[@data-slot="sheet-overlay"][1]');
	await expect(overlay).toHaveAttribute("data-expanded", "true");
	await expect(overlay).not.toHaveAttribute("data-entering", "true");
	return sidebar;
}

export async function openMobileNavigation(page: Page) {
	await page.getByRole("button", { name: "Toggle navigation", exact: true }).click();
	return waitForMobileNavigation(page);
}
