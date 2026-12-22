/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

test("production returns Discord and TikTok accounts to the preview and admits nobody outside the Automations page", () => {
	expect(runMcpProbe("autopost-callback-probe", [], 60000)).toEqual({ returned: ["discord", "tiktok"], admitted: 0 });
}, 65000);
