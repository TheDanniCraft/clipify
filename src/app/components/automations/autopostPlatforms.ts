import { IconBrandDiscord, IconBrandInstagram, IconBrandTiktok, IconBrandYoutube, type IconBolt } from "@tabler/icons-react";
import type { AutopostProvider } from "@lib/autopost";

export type AutopostPlatform = { id: AutopostProvider; name: string; account: string; icon: typeof IconBolt; hint: string };
export const autopostPlatforms: AutopostPlatform[] = [
	{ id: "discord", name: "Discord", account: "Discord", icon: IconBrandDiscord, hint: "Clipify's bot posts the clips into a channel of your server, and everyone there can use /clips." },
	{ id: "youtube", name: "YouTube Shorts", account: "YouTube", icon: IconBrandYoutube, hint: "Uploads vertical clips to your channel as Shorts." },
	{ id: "tiktok", name: "TikTok", account: "TikTok", icon: IconBrandTiktok, hint: "You check each clip and choose who can see it before it goes up." },
	{ id: "instagram", name: "Instagram Reels", account: "Instagram", icon: IconBrandInstagram, hint: "Needs a Professional (Business or Creator) Instagram account." },
];

/** Every platform is listed; the ones that do not work here yet cannot be opened. */
export function listedAutopostPlatforms(isAvailable: (id: AutopostProvider) => boolean) {
	return autopostPlatforms.map((platform) => ({ ...platform, comingSoon: !isAvailable(platform.id) }));
}
