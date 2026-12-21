/** @jest-environment node */
import { registerMcpPrompts, MCP_INSTRUCTIONS, MCP_EXAMPLE_PROMPTS } from "@/server/mcp/prompts";
test("discoverable prompts describe focused workflows without performing operations", () => {
	const prompts = new Map<string, { config: any; callback: any }>();
	registerMcpPrompts({ registerPrompt: (name: string, config: any, callback: any) => prompts.set(name, { config, callback }) } as any);
	expect(prompts.size).toBe(8);
	expect(MCP_EXAMPLE_PROMPTS).toHaveLength(8);
	for (const { config, callback } of prompts.values()) {
		expect(config.description.length).toBeGreaterThan(30);
		const messages = callback().messages;
		expect(messages[0]).toMatchObject({ role: "user", content: { type: "text" } });
		expect(messages[0].content.text).toMatch(/list_creators/);
		expect(messages[0].content.text).toMatch(/get_capabilities/);
	}
	expect(MCP_INSTRUCTIONS).toContain("expectedRevision");
	expect(MCP_INSTRUCTIONS).toContain("get_overlay_link");
	expect(MCP_INSTRUCTIONS).toContain("thumbnailUrl");
	expect(MCP_INSTRUCTIONS).toContain("avatarUrl");
	expect(MCP_INSTRUCTIONS).toContain("Never guess image URLs");
	expect(MCP_INSTRUCTIONS).toContain("For clip thumbnails and creator profile pictures");
	expect(prompts.get("filter-overlay")!.callback().messages[0].content.text).toContain("category IDs");
	expect(prompts.get("style-overlay")!.callback().messages[0].content.text).toContain("update_overlay_theme");
	expect(prompts.get("import-clips")!.callback().messages[0].content.text).toContain("commit_playlist_import");
	expect(prompts.get("first-overlay")!.callback().messages[0].content.text).toMatch(/create_overlay.*get_overlay_link.*Browser Source/);
	expect(prompts.get("streaming-link")!.callback().messages[0].content.text).toMatch(/private|credential/);
});

test("server metadata tells an AI app up front that Clipify is for Twitch streamers", async () => {
	const { MCP_SERVER_INFO } = await import("@/server/mcp/prompts");
	expect(MCP_SERVER_INFO).toMatchObject({ name: "Clipify", title: "Clipify for Twitch streamers", websiteUrl: "https://clipify.us" });
	expect(MCP_SERVER_INFO.description).toMatch(/Twitch channel/);
	expect(MCP_INSTRUCTIONS.startsWith("Clipify is for Twitch streamers.")).toBe(true);
	expect(MCP_INSTRUCTIONS).toContain("does not edit, generate, upload or download videos");
	expect(MCP_INSTRUCTIONS).toMatch(/list_creators → get_capabilities → .*create_overlay.* → get_overlay_link/);
});
