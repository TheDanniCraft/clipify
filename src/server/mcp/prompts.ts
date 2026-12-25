import type { McpServer } from "@modelcontextprotocol/server";

/** Shown by AI apps before the first tool call, so the Twitch fit is clear from the start. */
export const MCP_SERVER_INFO = {
	name: "Clipify",
	title: "Clipify for Twitch streamers",
	version: "1.0.0",
	websiteUrl: "https://clipify.us",
	description: "Turns the clips from your own Twitch channel into a clip overlay for OBS, playlists and website galleries. Requires a Twitch channel.",
};

export const MCP_INSTRUCTIONS =
	"Clipify is for Twitch streamers. It uses the clips people already made on the creator's Twitch channel to run a clip overlay in OBS, playlists and website galleries. It does not edit, generate, upload or download videos, and it cannot use YouTube, TikTok or local video files; if the user wants that, say so plainly instead of searching. For a new creator, the path to a working overlay is list_creators → get_capabilities → follow setup.nextSteps (usually create_overlay) → get_overlay_link, then the user adds that link to OBS as a Browser Source. Manage only creators approved for this connection. Begin with list_creators and get_capabilities. Follow returned setup and empty-result guidance. Clipify uses existing Twitch channel clips, not uploaded gameplay recordings. If clips are missing, explain get_clip_crawler_status before proposing any refresh; never call an incomplete cache an empty Twitch channel. Read-only access can inspect clips but cannot create resources. Use the existing dashboard guide or ask for the minimum needed connection permissions; do not suggest Pro for a permission denial. For clip thumbnails and creator profile pictures, use only the matching returned clip thumbnailUrl or creator avatarUrl. Never guess image URLs or substitute stock, generated, unrelated, or another clip's images. If an image URL is null or unavailable, show the title/name and link without an image; a returned default Twitch avatar is valid. Use focused overlay/gallery source, filters, playback/layout and theme tools for configuration changes; omitted fields stay unchanged. Read the relevant settings first and pass their configurationRevision as expectedRevision; reread on CONFLICT instead of overwriting newer changes. Saved playback settings differ from ephemeral overlay playback commands. Clip discovery reads the existing crawler cache, not a live Twitch clip scan. Check get_clip_crawler_status when data is missing or incomplete. Request refresh_clips only when the user wants a refresh; it runs in the background and shares the dashboard cooldown. For bulk playlist imports, present preview_playlist_import results and obtain user confirmation before commit_playlist_import. get_overlay_link returns a private credential-bearing streaming browser-source URL; get_player_embed and get_gallery_embed produce public website embeds. Scope approval does not bypass creator roles or plan limits. Tool annotations are hints; consequential actions still need the host's appropriate confirmation. Optional prompts provide suggested workflows, not permission to execute them automatically.";

import { MCP_EXAMPLE_PROMPTS } from "@lib/mcpPrompts";
export { MCP_EXAMPLE_PROMPTS } from "@lib/mcpPrompts";

export function registerMcpPrompts(server: McpServer) {
	for (const prompt of MCP_EXAMPLE_PROMPTS) {
		server.registerPrompt(prompt.name, { title: prompt.title, description: prompt.example }, () => ({
			description: prompt.title,
			messages: [{ role: "user" as const, content: { type: "text" as const, text: `${prompt.example}\n\nBegin with list_creators and get_capabilities for the selected creator; clarify ambiguous targets and respect permissions and plan limits. ${prompt.workflow}` } }],
		}));
	}
}
