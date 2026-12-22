/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

test("approves, pauses, retries and saves posts by the platform's rules", () => {
	expect(runMcpProbe("autopost-manage-probe", [], 60000)).toEqual({ ok: true });
}, 65000);
