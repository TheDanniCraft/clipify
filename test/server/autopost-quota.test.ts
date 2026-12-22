/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

test("holds back YouTube uploads until the shared daily quota resets", () => {
	expect(runMcpProbe("autopost-quota-probe", [], 60000)).toEqual({
		paused: { status: "queued", attempts: 0, error: "youtube_quota" },
		// The fixture has no stored clip, which proves the queue reached the next step.
		resumed: { status: "failed", attempts: 1, error: "clip_unavailable" },
	});
}, 65000);
