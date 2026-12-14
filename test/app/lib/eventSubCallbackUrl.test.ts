import { resolveEventSubCallbackUrl } from "@/app/lib/baseUrl";

describe("resolveEventSubCallbackUrl", () => {
	it("uses the configured production address outside previews", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", TWITCH_EVENTSUB_URL: "https://clipify.us/eventsub", TWITCH_EVENTSUB_PREVIEW_URL: "https://app.payloadbay.dev/ingress/twitch" })).toBe("https://clipify.us/eventsub");
	});

	it("sends every preview to the shared Payload Bay route when it is set", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", IS_PREVIEW: "true", COOLIFY_URL: "https://beta-12.clipify.cloud.thedannicraft.de", COOLIFY_RESOURCE_UUID: "preview", TWITCH_EVENTSUB_URL: "https://dev.example/eventsub", TWITCH_EVENTSUB_PREVIEW_URL: " https://app.payloadbay.dev/ingress/twitch " })).toBe("https://app.payloadbay.dev/ingress/twitch");
	});

	it("falls back to the preview's own address without a shared route", () => {
		expect(resolveEventSubCallbackUrl({ NODE_ENV: "production", IS_PREVIEW: "true", COOLIFY_URL: "https://beta-12.clipify.cloud.thedannicraft.de", COOLIFY_RESOURCE_UUID: "preview", TWITCH_EVENTSUB_URL: "https://dev.example/eventsub" })).toBe("https://beta-12.clipify.cloud.thedannicraft.de/eventsub");
	});
});
