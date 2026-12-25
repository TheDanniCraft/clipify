/** @jest-environment node */
import { runMcpProbe } from "../support/mcp/probe";

test.each(["preview", "production"])(
	"connects posting accounts through Better Auth on %s",
	(environment) => {
		expect(runMcpProbe("autopost-connection-probe", [environment], 60000)).toEqual({ connected: 3, signInBlocked: true, tokensRotated: true, disconnected: true });
	},
	65000,
);
