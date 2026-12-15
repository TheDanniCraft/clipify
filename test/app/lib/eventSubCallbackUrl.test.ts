import { resolveEventSubCallbackUrl } from "@/app/lib/baseUrl";

describe("resolveEventSubCallbackUrl", () => {
	it("uses the environment's configured address", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", TWITCH_EVENTSUB_URL: " https://app.payloadbay.dev/ingress/twitch " })).toBe("https://app.payloadbay.dev/ingress/twitch");
	});

	it("uses the configured address in a preview as well", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", IS_PREVIEW: "true", COOLIFY_URL: "https://beta-12.clipify.cloud.thedannicraft.de", COOLIFY_RESOURCE_UUID: "preview", TWITCH_EVENTSUB_URL: "https://app.payloadbay.dev/ingress/twitch" })).toBe("https://app.payloadbay.dev/ingress/twitch");
	});

	it("falls back to the deployment's own address without a configured one", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", IS_PREVIEW: "true", COOLIFY_URL: "https://beta-12.clipify.cloud.thedannicraft.de", COOLIFY_RESOURCE_UUID: "preview" })).toBe("https://beta-12.clipify.cloud.thedannicraft.de/eventsub");
	});
});
