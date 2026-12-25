import { redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import DashboardNavbar from "@components/dashboardNavbar";
import AutopostEditor from "@components/automations/autopostEditor";

export default async function AutomationsPage() {
	const user = await validateAuth();
	if (!user) redirect("/logout");
	return (
		<DashboardNavbar user={user} title='Automations' tagline='Let Clipify handle repeatable work after your streams'>
			<AutopostEditor key={user.id} user={user} />
		</DashboardNavbar>
	);
}
