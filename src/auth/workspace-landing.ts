import { and, desc, eq, ne, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { agencyAccountsTable, creatorAccountsTable, creatorIdentityLinksTable } from "@/db/schema";
import { member } from "@/db/auth-schema";

/**
 * The team workspace a new session should open for someone who came to Clipify as a team member.
 * Their own creator workspace was only added by connecting Twitch or by accepting an invitation with Twitch,
 * so the team membership is older or follows within a day. Everyone else keeps their own workspace.
 */
export async function findTeamWorkspace(authUserId: string): Promise<string | null> {
	const ownMember = alias(member, "own_member");
	const teamCreator = alias(creatorAccountsTable, "team_creator");
	const [team] = await db
		.select({ organizationId: member.organizationId })
		.from(creatorIdentityLinksTable)
		.innerJoin(creatorAccountsTable, eq(creatorAccountsTable.creatorId, creatorIdentityLinksTable.creatorId))
		.innerJoin(ownMember, and(eq(ownMember.organizationId, creatorAccountsTable.organizationId), eq(ownMember.userId, creatorIdentityLinksTable.authUserId)))
		.innerJoin(member, and(eq(member.userId, ownMember.userId), ne(member.organizationId, ownMember.organizationId), sql`${member.createdAt} <= ${ownMember.createdAt} + interval '1 day'`))
		.leftJoin(teamCreator, eq(teamCreator.organizationId, member.organizationId))
		.leftJoin(agencyAccountsTable, eq(agencyAccountsTable.organizationId, member.organizationId))
		.where(and(eq(creatorIdentityLinksTable.authUserId, authUserId), eq(creatorIdentityLinksTable.source, "twitch_onboarding"), or(notInArray(teamCreator.status, ["suspended", "purge_eligible"]), notInArray(agencyAccountsTable.status, ["suspended", "closed"]))))
		.orderBy(desc(member.createdAt))
		.limit(1);
	return team?.organizationId ?? null;
}

/** Agencies have their own home, so the default destination follows the open workspace. */
export async function workspaceHome(activeOrganizationId: string | null | undefined, returnUrl: string): Promise<string> {
	if (returnUrl && returnUrl !== "/dashboard") return returnUrl;
	if (!activeOrganizationId) return "/dashboard";
	const [agency] = await db.select({ organizationId: agencyAccountsTable.organizationId }).from(agencyAccountsTable).where(eq(agencyAccountsTable.organizationId, activeOrganizationId)).limit(1);
	return agency ? "/dashboard/agency" : "/dashboard";
}
