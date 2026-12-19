/** @jest-environment node */
import { flowProbe } from "../../support/mcp/probe";

test("a streamer arriving from an AI app is led from discovery to a working OBS overlay", () => {
	const journey = flowProbe("catalogue:workflow:first_overlay_journey");
	expect(journey.creators.items).toEqual([expect.objectContaining({ id: "fixture-creator" })]);
	expect(journey.creators.guidance).toMatchObject({ nextStep: { tool: "get_capabilities" } });
	expect(journey.before.setup.nextSteps[0]).toMatchObject({ tool: "create_overlay" });
	expect(journey.created.overlay.id).toEqual(expect.any(String));
	expect(journey.created.guidance).toMatchObject({ nextStep: { tool: "get_overlay_link" }, dashboardUrl: expect.stringContaining(`/dashboard/overlay/${journey.created.overlay.id}`) });
	expect(journey.created.guidance.message).toMatch(/Browser Source/);
	expect(journey.after.setup.nextSteps[0]).toMatchObject({ tool: "get_overlay_link" });
	expect(journey.link).toEqual({ hasUrl: true });
});

test("a streamer without Twitch clips is told so instead of receiving an empty result", () => {
	const journey = flowProbe("catalogue:workflow:first_overlay_journey:empty_complete");
	expect(journey.before.setup.nextSteps[0]).toMatchObject({ reason: "empty_collection", tool: null, message: expect.stringContaining("without finding any clips") });
});
