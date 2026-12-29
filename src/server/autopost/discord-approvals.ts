import "server-only";
import { and, asc, count, desc, eq, exists, gt, notExists, sql } from "drizzle-orm";
import { ButtonBuilder, ButtonStyle, SeparatorSpacingSize, type ContainerBuilder } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { resolveBaseUrl } from "@lib/baseUrl";
import { resolveCreatorMemberPermissions } from "@/auth/authorize-operation";
import { db } from "@/db/client";
import { autopostAutomationsTable as automations, autopostDestinationsTable as destinations, autopostPostsTable as posts, autopostRunsTable as runs, discordApprovalNoticesTable as notices, usersTable } from "@/db/schema";
import { activeCreator } from "./discord-creators";
import { escapeDiscordText, sendDiscordMessageTo } from "./discord";
import { answer, clipLink, linkButton, reply, textCard, update } from "./discord-cards";
import { askToConnect, chosenChannel, explainFailure } from "./discord-creator-tools";
import { discordPrincipal, teamDiscordAccounts } from "./discord-person";

/** Discord allows 40 parts in one message. */
const POSTS_SHOWN = 4;
const NOTICE_EXPIRES_MS = 24 * 60 * 60_000;
const platforms: Record<string, string> = { discord: "Discord", youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" };
const automationsUrl = () => new URL("/dashboard/automations", resolveBaseUrl()).toString();

/** Posts that can go out: with posting turned off, an approval would not do anything. */
const waiting = (creatorId: string) => and(eq(posts.creatorId, creatorId), eq(posts.status, "awaiting_approval"), eq(destinations.enabled, true), eq(automations.enabled, true));

/** Shows the next waiting posts, or null when there are none. */
async function approvalCard(creator: { id: string; username: string }, note = "", options: { mute?: boolean } = {}): Promise<ContainerBuilder | null> {
	const [rows, [total]] = await Promise.all([
		db.select({ post: posts, provider: destinations.provider, target: destinations.targetName }).from(posts).innerJoin(destinations, eq(destinations.id, posts.destinationId)).innerJoin(automations, eq(automations.id, destinations.automationId)).innerJoin(runs, eq(runs.id, posts.runId)).where(waiting(creator.id)).orderBy(desc(runs.streamStartedAt), asc(posts.rank), asc(posts.id)).limit(POSTS_SHOWN),
		db.select({ count: count() }).from(posts).innerJoin(destinations, eq(destinations.id, posts.destinationId)).innerJoin(automations, eq(automations.id, destinations.automationId)).where(waiting(creator.id)),
	]);
	if (!rows.length) return null;
	const card = textCard(`${note ? `${note}\n` : ""}## Clips waiting for your approval\n-# ${escapeDiscordText(creator.username)}, ${total.count} ${total.count === 1 ? "post" : "posts"} waiting`);
	for (const { post, provider, target } of rows) {
		const title = post.title || post.clipTitle;
		const text = `**${clipLink({ id: post.clipId, title })}**\nTo ${platforms[provider] ?? provider}${target ? ` (${escapeDiscordText(target)})` : ""}`;
		const thumbnail = post.clipThumbnailUrl?.startsWith("https://") ? post.clipThumbnailUrl : null;
		card.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
		if (thumbnail) card.addSectionComponents((section) => section.addTextDisplayComponents((display) => display.setContent(text)).setThumbnailAccessory((accessory) => accessory.setURL(thumbnail)));
		else card.addTextDisplayComponents((display) => display.setContent(text));
		card.addActionRowComponents((row) =>
			row.setComponents(
				// TikTok requires its own form, where the creator chooses who can see the video.
				provider === "tiktok" ? linkButton("Review on Clipify", automationsUrl()) : new ButtonBuilder().setStyle(ButtonStyle.Success).setLabel("Approve").setCustomId(`post:approve:${post.id}`),
				new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel("Skip").setCustomId(`post:skip:${post.id}`),
			),
		);
	}
	card.addSeparatorComponents((separator) => separator.setSpacing(SeparatorSpacingSize.Small));
	return card.addActionRowComponents((row) => row.setComponents(linkButton("Edit on Clipify", automationsUrl()), ...(options.mute ? [new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel("Turn messages off").setCustomId("messages:off")] : [])));
}

export async function approvalsCommand(discordUserId: string | undefined, name: string | null) {
	const chosen = await chosenChannel(discordUserId, name, "creator:update");
	if (!("creator" in chosen)) return chosen;
	return answer((await approvalCard(chosen.creator)) ?? textCard("No clips are waiting for your approval."));
}

export async function handleApprovalButton(discordUserId: string | undefined, action: string, postId: string) {
	const principal = await discordPrincipal(discordUserId);
	if (!principal) return askToConnect();
	if (!/^[0-9a-f-]{36}$/i.test(postId) || (action !== "approve" && action !== "skip")) return reply("This button does not work anymore.");
	const [row] = await db
		.select({ post: posts, provider: destinations.provider, creator: { id: usersTable.id, username: usersTable.username } })
		.from(posts)
		.innerJoin(destinations, eq(destinations.id, posts.destinationId))
		.innerJoin(usersTable, eq(usersTable.id, posts.creatorId))
		.where(eq(posts.id, postId))
		.limit(1);
	if (!row) return reply("This post no longer exists.");
	try {
		const { approveAutopostPost, updateAutopostPosts } = await import("./manage");
		const { post, creator } = row;
		const approve = action === "approve";
		// Someone may already have decided this on the website, and an approved post must not be pulled back from here.
		const stale = post.status !== "awaiting_approval";
		const result = stale ? { success: false as const, error: "This post was already handled." } : approve ? await approveAutopostPost(principal, { ownerId: creator.id, id: post.id, title: post.title, caption: post.caption }) : await updateAutopostPosts(principal, { ownerId: creator.id, ids: [post.id], action: "dismiss" });
		// The list of waiting posts is only shown to people who may handle them.
		if (stale && !(await resolveCreatorMemberPermissions({ creatorId: creator.id, authUserId: principal.authUserId })).permissions.includes("creator:update")) return reply("You may not do this for this channel.");
		const title = `**${escapeDiscordText(post.title || post.clipTitle)}**`;
		const note = !result.success ? result.error : approve ? `Approved: ${title} goes to ${platforms[row.provider] ?? row.provider} shortly.` : `Skipped: ${title}`;
		return update((await approvalCard(creator, note)) ?? textCard(`${note}\n\nNothing else is waiting.`));
	} catch (error) {
		return reply(explainFailure(error, "approve-post"));
	}
}

/** Tells the creator's team once per stream that clips wait for them. */
export async function announceWaitingPosts(now = Date.now()) {
	const due = await db
		.select({ runId: runs.id, creator: { id: usersTable.id, username: usersTable.username } })
		.from(runs)
		.innerJoin(usersTable, eq(usersTable.id, runs.creatorId))
		.where(
			and(
				eq(runs.status, "done"),
				gt(runs.streamEndedAt, new Date(now - NOTICE_EXPIRES_MS)),
				activeCreator,
				exists(
					db
						.select({ found: sql`1` })
						.from(posts)
						.innerJoin(destinations, eq(destinations.id, posts.destinationId))
						.innerJoin(automations, eq(automations.id, destinations.automationId))
						.where(and(eq(posts.runId, runs.id), eq(posts.status, "awaiting_approval"), eq(destinations.enabled, true), eq(automations.enabled, true))),
				),
				notExists(
					db
						.select({ found: sql`1` })
						.from(notices)
						.where(eq(notices.runId, runs.id)),
				),
			),
		)
		.limit(20);
	let sent = 0;
	for (const { runId, creator } of due) {
		// The row claims the stream; a second server then has nothing left to announce.
		if (!(await db.insert(notices).values({ runId }).onConflictDoNothing().returning({ runId: notices.runId })).length) continue;
		try {
			for (const person of await teamDiscordAccounts(creator.id)) {
				if (!(await resolveCreatorMemberPermissions({ creatorId: creator.id, authUserId: person.authUserId })).permissions.includes("creator:update")) continue;
				const card = await approvalCard(creator, "", { mute: true });
				if (card && (await sendDiscordMessageTo(person.discordUserId, card, `a${runId.replaceAll("-", "").slice(0, 24)}`))) sent++;
			}
		} catch (error) {
			// Discord recognizes a message that already went out, so everyone can simply be tried again.
			if (error && typeof error === "object" && "code" in error && error.code === "discord_unavailable") await db.delete(notices).where(eq(notices.runId, runId));
			else captureUnexpectedError(error, "discord-bot", "announce-waiting-posts");
		}
	}
	return sent;
}
