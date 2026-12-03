/** @jest-environment node */
import { runMcpProbe } from "../../support/mcp/probe";
test("connected apps read their signed-in users' Clipify permissions for the granted creator", () => {
	expect(runMcpProbe("member-access-probe", [])).toEqual({ owner: true, teamRoles: true, outsider: true, strangerRefused: true, admin: true, proRule: true, otherCreatorRefused: true, revokedRefused: true });
});
