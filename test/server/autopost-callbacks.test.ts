/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

test("Discord and TikTok accounts return to the preview, TikTok through production, and admit nobody outside the Automations page", () => {
	expect(runMcpProbe("autopost-callback-probe", [], 60000)).toEqual({ returned: ["discord", "tiktok"], admitted: 0 });
}, 65000);
