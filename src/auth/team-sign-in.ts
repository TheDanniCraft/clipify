import { and, eq, gt, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { invitation, member, organization } from "@/db/auth-schema";
import { creatorAccountsTable, creatorIdentityLinksTable } from "@/db/schema";
import { workspaceHome } from "./workspace-landing";

type SignedIn = { user: { id: string; email: string }; session: object };
type TeamWorkspace = { id: string; name: string; logo: string | null; metadata: string | null };

/** Where someone goes after choosing Twitch on the team member page: their team, a waiting invitation, or a choice between workspaces. */
export async function resolveTeamSignIn({ user, session }: SignedIn, returnUrl: string): Promise<{ redirectTo: string } | { workspaces: TeamWorkspace[] }> {
	const activeOrganizationId = (session as { activeOrganizationId?: string | null }).activeOrganizationId;
	if (activeOrganizationId) return { redirectTo: await workspaceHome(activeOrganizationId, returnUrl) };
	const [own] = await db.select({ organizationId: creatorAccountsTable.organizationId }).from(creatorIdentityLinksTable).innerJoin(creatorAccountsTable, eq(creatorAccountsTable.creatorId, creatorIdentityLinksTable.creatorId)).where(eq(creatorIdentityLinksTable.authUserId, user.id)).limit(1);
	const workspaces = await db.select({ id: organization.id, name: organization.name, logo: organization.logo, metadata: organization.metadata }).from(member).innerJoin(organization, eq(organization.id, member.organizationId)).where(eq(member.userId, user.id)).orderBy(organization.name);
	if (workspaces.some((workspace) => workspace.id !== own?.organizationId)) return { workspaces };
	const [invited] = await db
		.select({ id: invitation.id })
		.from(invitation)
		.where(and(eq(invitation.email, user.email.toLowerCase()), eq(invitation.status, "pending"), gt(invitation.expiresAt, new Date()), ne(invitation.organizationId, own?.organizationId ?? "")))
		.orderBy(invitation.expiresAt)
		.limit(1);
	return { redirectTo: invited ? `/accept-invitation?invitationId=${encodeURIComponent(invited.id)}` : returnUrl };
}
