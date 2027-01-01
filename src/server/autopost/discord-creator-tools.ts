import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type APIInteractionResponse, type ContainerBuilder } from "discord.js";
import { captureUnexpectedError } from "@lib/sentryServer";
import { resolveBaseUrl } from "@lib/baseUrl";
import type { Permission } from "@/auth/permissions";
import { db } from "@/db/client";
import { overlaysTable, playlistClipsTable, playlistsTable } from "@/db/schema";
import { StatusOptions } from "@types";
import { readStreamClips } from "./runs";
import { escapeDiscordText } from "./discord";
import { answer, bold, byViews, clipListCard, linkButton, reply, shortText, textCard, update } from "./discord-cards";
import { connectionsPageUrl, discordPrincipal, managedCreators, setApprovalMessages, wantsApprovalMessages, type DiscordPrincipal, type ManagedCreator } from "./discord-person";

const DAY_MS = 86_400_000;
const page = (path: string) => new URL(path, resolveBaseUrl()).toString();
const buttons = (...items: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().setComponents(items);
const withButtons = (card: ContainerBuilder, ...items: ButtonBuilder[]) => card.addActionRowComponents(buttons(...items));

const isResponse = <T extends object>(value: T | APIInteractionResponse): value is APIInteractionResponse => "type" in value;
export const askToConnect = () => answer(withButtons(textCard("Link your Clipify account first, so Clipify knows which channel is yours."), linkButton("Connect", connectionsPageUrl())));

/** The named channel, the person's own one, or the only one they work on. */
export async function chosenChannel(discordUserId: string | undefined, name: string | null, permission: Permission): Promise<{ principal: DiscordPrincipal; creator: ManagedCreator } | APIInteractionResponse> {
	const principal = await discordPrincipal(discordUserId);
	if (!principal) return askToConnect();
	const creators = await managedCreators(principal, permission);
	if (!creators.length) return reply("Your Clipify account has no channel you may do this for.");
	const wanted = name?.trim().replace(/^@/, "").toLowerCase();
	const creator = wanted ? creators.find(({ username }) => username.toLowerCase() === wanted) : creators[0].own || creators.length === 1 ? creators[0] : undefined;
	if (creator) return { principal, creator };
	return reply(wanted ? `You cannot do this for ${bold(name!.trim())}.` : "You work on several channels. Add `channel` to pick one.");
}

export async function managedNames(discordUserId: string | undefined, typed: string) {
	const principal = await discordPrincipal(discordUserId);
	const creators = principal ? await managedCreators(principal, "creator:read") : [];
	return creators.map(({ username }) => username).filter((username) => username.toLowerCase().startsWith(typed.toLowerCase()));
}

/** What a refused action means for the person. Anything unexpected is reported. */
export function explainFailure(error: unknown, action: string) {
	switch (error instanceof Error ? error.message : "") {
		case "ACCESS_DENIED":
			return "You may not do this for this channel.";
		case "FEATURE_RESTRICTED":
			return "This needs Clipify Pro.";
		case "PLAN_LIMIT_REACHED":
			return "This playlist is full on the free plan. Clipify Pro removes the limit.";
		case "RESOURCE_UNAVAILABLE":
			return "This no longer exists on Clipify.";
		case "INVALID_INPUT":
			return "Only clips from your own channel work here.";
		case "SERVICE_UNAVAILABLE":
			return "Twitch did not answer. Try again in a moment.";
		case "REVISION_CONFLICT":
			return "This was just changed somewhere else. Try again.";
		default:
			captureUnexpectedError(error, "discord-bot", action);
			return "Something went wrong. Try again in a moment.";
	}
}

async function connectCard(principal: DiscordPrincipal) {
	const [creators, messages] = await Promise.all([managedCreators(principal, "creator:read"), wantsApprovalMessages(principal.authUserId)]);
	const channels = creators.map(({ username }) => bold(username)).join(", ");
	return withButtons(
		textCard(`## Your Clipify account is linked\n${channels ? `You can manage ${channels} from Discord with \`/overlay\`, \`/posts\` and \`/stats\`.` : "It has no channel you can manage yet."}\n\nMessages about clips that wait for your approval are **${messages ? "on" : "off"}**.`),
		new ButtonBuilder()
			.setStyle(ButtonStyle.Secondary)
			.setLabel(messages ? "Turn messages off" : "Turn messages on")
			.setCustomId(`messages:${messages ? "off" : "on"}`),
		linkButton("Manage connection", connectionsPageUrl()),
	);
}

export async function connectCommand(discordUserId: string | undefined) {
	const principal = await discordPrincipal(discordUserId);
	if (principal) return answer(await connectCard(principal));
	return answer(withButtons(textCard("## Link your Clipify account\nThen you can control your overlay, save clips to playlists and approve posts right here. Clipify opens in your browser and asks Discord who you are."), linkButton("Connect", connectionsPageUrl())));
}

export async function handleConnectButton(discordUserId: string | undefined, wanted: boolean) {
	const principal = await discordPrincipal(discordUserId);
	if (!principal) return askToConnect();
	await setApprovalMessages(principal.authUserId, wanted);
	return update(await connectCard(principal));
}

export async function statsCommand(discordUserId: string | undefined, name: string | null, now: Date) {
	const chosen = await chosenChannel(discordUserId, name, "creator:read");
	if (isResponse(chosen)) return chosen;
	const { creator } = chosen;
	const clips = await readStreamClips(creator.id, new Date(now.getTime() - 60 * DAY_MS), now);
	const since = now.getTime() - 30 * DAY_MS;
	const recent = clips.filter((clip) => Date.parse(clip.created_at) >= since);
	const number = (value: number) => new Intl.NumberFormat("en-US").format(value);
	const counts = new Map<string, number>();
	for (const { creator_name: clipper } of recent) if (clipper) counts.set(clipper, (counts.get(clipper) ?? 0) + 1);
	const clippers = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
	const views = recent.reduce((sum, clip) => sum + (clip.view_count ?? 0), 0);
	const lines = [`**${number(recent.length)}** new clips, ${number(clips.length - recent.length)} in the 30 days before`, `**${number(views)}** views on them`, ...(clippers.length ? [`Most active clippers: ${clippers.map(([clipper, count]) => `${escapeDiscordText(clipper)} (${count})`).join(", ")}`] : [])];
	return answer(clipListCard({ creator: { ...creator, publicPage: false }, heading: `${escapeDiscordText(creator.username)} in the last 30 days`, intro: lines.join("\n"), clips: recent.sort(byViews).slice(0, 3) }));
}

type Playback = { paused: boolean; showPlayer: boolean; volume: number; muted: boolean };
const VOLUME_STEP = 10;

/** The remote. A command is only sent, so the new state is shown before the player has reported it. */
async function overlayCard(principal: DiscordPrincipal, creatorId: string, overlayId: string | null, note = "", expected: Partial<Playback> = {}) {
	const overlays = await db
		.select({ id: overlaysTable.id, name: overlaysTable.name })
		.from(overlaysTable)
		.where(and(eq(overlaysTable.ownerId, creatorId), eq(overlaysTable.status, StatusOptions.Active)))
		.orderBy(asc(overlaysTable.createdAt))
		.limit(25);
	if (!overlays.length) return withButtons(textCard("This channel has no active overlay yet."), linkButton("Open overlays", page("/dashboard/overlays")));
	const { overlaySubscribers } = await import("@store/overlaySubscribers");
	const open = (id: string) => [...(overlaySubscribers.get(id) ?? [])].some((socket) => socket.role === "overlay" && socket.readyState === 1);
	const overlay = overlays.find(({ id }) => id === overlayId) ?? overlays.find(({ id }) => open(id)) ?? overlays[0];
	const { getOverlayRuntime } = await import("@/server/resources/remote");
	const runtime = (await getOverlayRuntime(principal, { creatorId, overlayId: overlay.id })) as { error?: unknown; status?: string; playback?: Playback | null; nowPlaying?: { title?: string | null } | null; queuePreview?: { items?: unknown[] } | null };
	if (!runtime.status || !("playback" in runtime)) return textCard("Controlling the overlay from Discord needs Clipify Pro.");
	const connected = runtime.status === "connected";
	const playback: Playback = { paused: false, showPlayer: true, volume: 50, muted: false, ...runtime.playback, ...expected };
	const state = !connected ? "Not open in OBS right now." : [playback.paused ? "Paused" : "Playing", ...(playback.showPlayer ? [] : ["hidden"]), playback.muted ? "muted" : `volume ${Math.round(playback.volume)}%`].join(", ");
	const title = connected && runtime.nowPlaying?.title;
	const card = textCard(`## ${escapeDiscordText(overlay.name)}\n${state}${title ? `\n-# ${escapeDiscordText(shortText(title, 200))}` : ""}${note ? `\n\n${note}` : ""}`);
	if (overlays.length > 1) card.addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(new StringSelectMenuBuilder().setCustomId("overlays").addOptions(overlays.map(({ id, name }) => ({ label: shortText(name, 100) || "Overlay", value: id, default: id === overlay.id, ...(open(id) ? { description: "Open right now" } : {}) })))));
	const control = (label: string, command: string, style: ButtonStyle = ButtonStyle.Secondary, usable = connected) => new ButtonBuilder().setStyle(style).setLabel(label).setCustomId(`overlay:${command}:${overlay.id}`).setDisabled(!usable);
	const volume = (change: number) => Math.min(100, Math.max(0, Math.round(playback.volume) + change));
	return card
		.addActionRowComponents(buttons(playback.paused ? control("Play", "play", ButtonStyle.Primary) : control("Pause", "pause", ButtonStyle.Primary), control("Skip", "skip"), playback.showPlayer ? control("Hide", "hide") : control("Show", "show"), control("Refresh", "refresh", ButtonStyle.Secondary, true)))
		.addActionRowComponents(buttons(control("Quieter", `volume-${volume(-VOLUME_STEP)}-down`, ButtonStyle.Secondary, connected && playback.volume > 0), control("Louder", `volume-${volume(VOLUME_STEP)}-up`, ButtonStyle.Secondary, connected && playback.volume < 100), playback.muted ? control("Unmute", "unmute") : control("Mute", "mute"), control("Clear queue", "clear", ButtonStyle.Danger, true)));
}

export async function overlayCommand(discordUserId: string | undefined, name: string | null) {
	const chosen = await chosenChannel(discordUserId, name, "overlay:control");
	if (isResponse(chosen)) return chosen;
	try {
		return answer(await overlayCard(chosen.principal, chosen.creator.id, null));
	} catch (error) {
		return reply(explainFailure(error, "overlay"));
	}
}

async function overlayOwner(overlayId: string) {
	if (!/^[0-9a-f-]{36}$/i.test(overlayId)) return null;
	const [overlay] = await db.select({ ownerId: overlaysTable.ownerId }).from(overlaysTable).where(eq(overlaysTable.id, overlayId)).limit(1);
	return overlay?.ownerId ?? null;
}

const OVERLAY_COMMANDS: Record<string, Partial<Playback>> = { play: { paused: false }, pause: { paused: true }, skip: {}, hide: { showPlayer: false }, show: { showPlayer: true }, mute: { muted: true }, unmute: { muted: false } };

export async function handleOverlayButton(discordUserId: string | undefined, action: string, overlayId: string) {
	const [principal, creatorId] = await Promise.all([discordPrincipal(discordUserId), overlayOwner(overlayId)]);
	if (!principal) return askToConnect();
	if (!creatorId) return reply("This overlay no longer exists.");
	try {
		const { clearOverlayQueue, controlOverlay } = await import("@/server/resources/remote");
		const volume = Number(/^volume-(\d{1,3})-/.exec(action)?.[1] ?? Number.NaN);
		const command = Number.isNaN(volume) ? action : "volume";
		let note = "";
		let expected: Partial<Playback> = {};
		if (action === "clear") {
			const result = (await clearOverlayQueue(principal, { creatorId, overlayId, queue: "all" })) as { removed?: { viewer: number; moderator: number } };
			if (result.removed) note = `Removed ${result.removed.viewer + result.removed.moderator} waiting clips.`;
		} else if (command === "volume" || Object.hasOwn(OVERLAY_COMMANDS, command)) {
			const result = (await controlOverlay(principal, { creatorId, overlayId, command, ...(command === "volume" ? { volume } : {}) })) as { status?: string };
			if (result.status === "sent") {
				expected = command === "volume" ? { volume } : OVERLAY_COMMANDS[command];
				if (command === "skip") note = "Skipped to the next clip.";
			}
		}
		return update(await overlayCard(principal, creatorId, overlayId, note, expected));
	} catch (error) {
		return reply(explainFailure(error, "overlay"));
	}
}

export const chooseOverlay = (discordUserId: string | undefined, overlayId: string) => handleOverlayButton(discordUserId, "refresh", overlayId);

export async function saveToPlaylist(discordUserId: string | undefined, slug: string | undefined) {
	const principal = await discordPrincipal(discordUserId);
	if (!principal) return askToConnect();
	// The button has to carry the clip, and Discord allows 100 characters.
	if (!slug || slug.length > 90) return reply("This message has no Twitch clip.");
	const creators = await managedCreators(principal, "playlist-items:manage");
	const playlists = creators.length
		? await db
				.select({ id: playlistsTable.id, name: playlistsTable.name, ownerId: playlistsTable.ownerId })
				.from(playlistsTable)
				.where(
					inArray(
						playlistsTable.ownerId,
						creators.map(({ id }) => id),
					),
				)
				.orderBy(desc(playlistsTable.updatedAt))
				.limit(25)
		: [];
	if (!playlists.length) return answer(withButtons(textCard("You have no playlist yet."), linkButton("Create a playlist", page("/dashboard/playlists"))));
	const names = new Map(creators.map(({ id, username }) => [id, username]));
	return answer(
		textCard("Which playlist should get this clip?").addActionRowComponents(
			new ActionRowBuilder<StringSelectMenuBuilder>().setComponents(
				new StringSelectMenuBuilder()
					.setCustomId(`playlist:${slug}`)
					.setPlaceholder("Choose a playlist")
					.addOptions(playlists.map(({ id, name, ownerId }) => ({ label: shortText(name, 100) || "Playlist", value: id, ...(creators.length > 1 ? { description: names.get(ownerId) } : {}) }))),
			),
		),
	);
}

export async function choosePlaylist(discordUserId: string | undefined, slug: string, playlistId: string) {
	const principal = await discordPrincipal(discordUserId);
	if (!principal) return askToConnect();
	if (!/^[0-9a-f-]{36}$/i.test(playlistId)) return reply("This playlist no longer exists.");
	const [[playlist], [present]] = await Promise.all([
		db.select().from(playlistsTable).where(eq(playlistsTable.id, playlistId)).limit(1),
		db
			.select({ id: playlistClipsTable.clipId })
			.from(playlistClipsTable)
			.where(and(eq(playlistClipsTable.playlistId, playlistId), eq(playlistClipsTable.clipId, slug)))
			.limit(1),
	]);
	const mine = playlist && (await managedCreators(principal, "playlist-items:manage")).some(({ id }) => id === playlist.ownerId);
	if (!mine) return reply("This playlist no longer exists.");
	const name = `**${escapeDiscordText(playlist.name)}**`;
	if (present) return update(textCard(`This clip is already in ${name}.`));
	try {
		const { addPlaylistItems } = await import("@/server/resources/playlists");
		await addPlaylistItems(principal, { creatorId: playlist.ownerId, playlistId, expectedRevision: playlist.configurationRevision, clipIds: [slug] });
		return update(withButtons(textCard(`Saved to ${name}.`), linkButton("Open playlist", page(`/dashboard/playlist/${playlistId}`))));
	} catch (error) {
		return reply(explainFailure(error, "save-to-playlist"));
	}
}
