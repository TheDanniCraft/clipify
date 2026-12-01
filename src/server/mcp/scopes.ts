import { workflowPermissions } from "./workflows/catalogue";
export const MCP_SCOPES = [...new Set(Object.values(workflowPermissions)), "creator:read", "overlay:read", "overlay:create", "overlay:update", "overlay:delete", "playlist:read", "playlist:create", "playlist:update", "playlist:delete", "playlist-items:manage", "feedback:create"] as const;
export const IDENTITY_SCOPES = ["openid", "profile", "email"] as const;
/** A "Sign in with Clipify" request: OpenID identity only, no creator access. */
export function isIdentityRequest(scopes: readonly string[]): boolean {
	return scopes.includes("openid") && scopes.every((scope) => (IDENTITY_SCOPES as readonly string[]).includes(scope));
}
const READ_SCOPES = ["creator:read", "overlay:read", "playlist:read", "gallery:read", "runner:read"];
export function consentPreset(preset: "read" | "edit"): string[] {
	return preset === "read" ? [...READ_SCOPES] : [...READ_SCOPES, "overlay:create", "overlay:update", "playlist:create", "playlist:update", "playlist-items:manage", "gallery:create", "gallery:update", "runner:update"];
}
export function validateSelectedScopes(selected: readonly string[], requested: readonly string[]): string[] {
	const supported: readonly string[] = [...MCP_SCOPES, "offline_access"];
	if (!selected.length || selected.some((scope) => !supported.includes(scope) || !requested.includes(scope))) throw new Error("INVALID_INPUT");
	return [...new Set(selected)];
}
