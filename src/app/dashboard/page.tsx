import { redirect } from "next/navigation";
import { getDashboardNavbarUser } from "@/auth/navigation-user";
import { validateAuth } from "@actions/auth";
import DashboardNavbar from "@components/dashboardNavbar";
import CreatorOverview from "@components/creator/creatorOverview";
import { ownsCreator } from "@/auth/creator-ownership";
import { getFeatureAccess } from "@lib/featureAccess";
import ChatwootData from "@components/chatwootData";
export default async function Dashboard({ searchParams }: { searchParams?: Promise<{ tab?: string | string[]; agency?: string | string[] }> } = {}) {
	const params = await searchParams;
	if (params?.agency === "unavailable") redirect("/dashboard/agency");
	const user = await validateAuth();
	if (!user) redirect((await getDashboardNavbarUser()) ? "/dashboard/agency" : "/logout");
	const tab = params?.tab;
	if (typeof tab === "string" && ["overlays", "playlists", "galleries", "runners"].includes(tab)) redirect(`/dashboard/${tab}`);
	return (
		<>
			<ChatwootData user={user} />
			<DashboardNavbar user={user} title='Home' tagline='Your streams and clips at a glance'>
				<CreatorOverview key={user.id} creatorId={user.id} analyticsAllowed={getFeatureAccess(user, "creator_page_analytics").allowed} showClipped={Boolean(user.adminView) || (await ownsCreator(user.id))} />
			</DashboardNavbar>
		</>
	);
}
