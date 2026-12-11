"use server";

import { db } from "@/db/client";
import { settingsTable, usersTable } from "@/db/schema";
import { getCachedClipByOwner, getCreatorTwitchDetails, getTwitchClipPlaybackUrl } from "@actions/twitch";
import { resolveCreatorPageVisibility, type CreatorClipQuery } from "@lib/creatorPage";
import { resolveUserEntitlements } from "@lib/entitlements";
import { getFeatureAccess } from "@lib/featureAccess";
import { getMemberBadges } from "@lib/membership";
import { memberCardIdForUser } from "@/server/memberCardId";
import { getCachedClipPageByOwner } from "@actions/database";
import { eq, sql } from "drizzle-orm";
import { cache } from "react";

const getCreator = cache(async (username: string) => {
	const rows = await db
		.select({ user: usersTable, settings: settingsTable })
		.from(usersTable)
		.leftJoin(settingsTable, eq(settingsTable.id, usersTable.id))
		.where(sql`lower(${usersTable.username}) = lower(${username})`)
		.limit(1)
		.execute();
	const row = rows[0];
	if (!row || row.user.disabled || row.settings?.creatorPageEnabled === false) return null;
	const visibility = resolveCreatorPageVisibility(row.settings ?? { showOnCommunityPage: false }) as "discoverable" | "unlisted";
	return { ...row, visibility, entitlements: await resolveUserEntitlements(row.user) };
});

const getCreatorPresentation = cache(async (username: string) => {
	const creator = await getCreator(username);
	if (!creator) return null;
	const [twitch, badges] = await Promise.all([getCreatorTwitchDetails(creator.user.username, creator.user.id), getMemberBadges(creator.user.id)]);
	const twitchBadge = twitch.profile?.broadcaster_type === "partner" ? "Twitch Partner" : twitch.profile?.broadcaster_type === "affiliate" ? "Twitch Affiliate" : null;
	const clipifyBadge = badges.some((badge) => badge.slug === "partner") ? "Clipify Partner" : creator.entitlements.effectivePlan === "pro" ? "Clipify Pro" : "Clipify Creator";
	const socialPreviewAccess = getFeatureAccess({ ...creator.user, entitlements: creator.entitlements }, "creator_page_social_preview").allowed;
	return {
		ownerId: creator.user.id,
		creator: {
			id: creator.user.id,
			username: creator.user.username,
			avatar: twitch.profile?.profile_image_url || creator.user.avatar,
			description: creator.settings?.creatorPageShowBio === false ? "" : twitch.profile?.description || "",
			createdAt: creator.user.createdAt,
			memberNumber: creator.user.memberNumber,
			memberCardId: memberCardIdForUser(creator.user.id),
			badges,
			visibility: creator.visibility,
			twitchBadge,
			clipifyBadge,
			live: twitch.live,
			socialTitle: socialPreviewAccess ? (creator.settings?.creatorPageSocialTitle ?? null) : null,
			socialDescription: socialPreviewAccess ? (creator.settings?.creatorPageSocialDescription ?? null) : null,
		},
	};
});

export async function getCreatorPageMetadata(username: string) {
	const creator = await getCreator(username);
	if (!creator) return null;
	const socialPreviewAccess = getFeatureAccess({ ...creator.user, entitlements: creator.entitlements }, "creator_page_social_preview").allowed;
	return {
		username: creator.user.username,
		visibility: creator.visibility,
		memberCardId: memberCardIdForUser(creator.user.id),
		socialTitle: socialPreviewAccess ? (creator.settings?.creatorPageSocialTitle ?? null) : null,
		socialDescription: socialPreviewAccess ? (creator.settings?.creatorPageSocialDescription ?? null) : null,
	};
}

export async function getCreatorPage(username: string, query: CreatorClipQuery = {}) {
	const presentation = await getCreatorPresentation(username);
	if (!presentation) return null;
	const page = await getCachedClipPageByOwner(presentation.ownerId, query);
	return {
		creator: presentation.creator,
		...page,
	};
}

export async function getCreatorClipPage(username: string, query: CreatorClipQuery) {
	const creator = await getCreator(username);
	if (!creator) return null;
	return getCachedClipPageByOwner(creator.user.id, query);
}

export async function canPlayPublicCreatorClip(username: string, clipId: string, broadcasterId: string) {
	const creator = await getCreator(username);
	if (!creator || creator.user.id !== broadcasterId) return false;
	const clip = await getCachedClipByOwner(broadcasterId, clipId);
	return clip?.id === clipId && clip.broadcaster_id === broadcasterId;
}

export async function getCreatorClipPlayback(username: string, clipId: string, light?: boolean) {
	const creator = await getCreator(username);
	if (!creator) return null;
	const clip = await getCachedClipByOwner(creator.user.id, clipId);
	if (!clip) return null;
	let playbackUrl: string | null = null;
	try {
		playbackUrl = (await getTwitchClipPlaybackUrl(clip.id, clip.broadcaster_id, { kind: "creator", username, ...(light === true ? { light: true } : {}) })) ?? null;
	} catch {
		playbackUrl = null;
	}
	return { clip, playbackUrl };
}
