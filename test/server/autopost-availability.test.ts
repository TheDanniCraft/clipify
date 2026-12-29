import { availableAutopostProviders } from "@/auth/autopost-providers";

const credentials = { DISCORD_CLIENT_ID: "id", DISCORD_CLIENT_SECRET: "secret", DISCORD_BOT_TOKEN: "bot", TIKTOK_CLIENT_KEY: "key", TIKTOK_CLIENT_SECRET: "secret", INSTAGRAM_APP_ID: "id", INSTAGRAM_APP_SECRET: "secret", YOUTUBE_CLIENT_ID: "id", YOUTUBE_CLIENT_SECRET: "secret" };

it("opens every configured destination outside production", () => {
	expect(availableAutopostProviders({ ...credentials, APP_ENV: "development" })).toEqual({ discord: true, youtube: true, tiktok: true, instagram: true });
	expect(availableAutopostProviders({ APP_ENV: "development" })).toEqual({ discord: false, youtube: false, tiktok: false, instagram: false });
});

it("opens YouTube in production and keeps TikTok and Instagram closed until they are approved", () => {
	expect(availableAutopostProviders({ ...credentials, APP_ENV: "production" })).toEqual({ discord: true, youtube: true, tiktok: false, instagram: false });
});

it("lets admins use TikTok and Instagram in production before they are approved", () => {
	expect(availableAutopostProviders({ ...credentials, APP_ENV: "production" }, { admin: true })).toEqual({ discord: true, youtube: true, tiktok: true, instagram: true });
	expect(availableAutopostProviders({ APP_ENV: "production" }, { admin: true })).toMatchObject({ tiktok: false, instagram: false });
});
