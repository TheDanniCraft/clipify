import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Switches the theme in place, as another tab changing it would: next-themes
 * listens for the `storage` event, so open dialogs and drafts are preserved.
 * Then records the current state in that theme.
 */
export async function captureInTheme(page: Page, info: TestInfo, theme: "light" | "dark", name = "end-state") {
	await page.evaluate((value) => {
		localStorage.setItem("theme", value);
		window.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: value }));
	}, theme);
	await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
	await page.screenshot({ path: info.outputPath(`${name}-${theme}.png`), fullPage: true, animations: "disabled" });
}
