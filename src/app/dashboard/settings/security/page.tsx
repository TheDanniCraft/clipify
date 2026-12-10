import { redirect } from "next/navigation";
import DashboardNavbar from "@components/dashboardNavbar";
import { getDashboardNavbarUser } from "@/auth/navigation-user";
import SecuritySettingsPanel from "../security-panel";

/** Personal sign-in settings, also for team and agency members who cannot open the workspace's account settings. */
export default async function SecuritySettingsPage() {
	const user = await getDashboardNavbarUser();
	if (!user) redirect("/login?returnUrl=%2Fdashboard%2Fsettings%2Fsecurity");
	return (
		<DashboardNavbar user={user} title='Sign-in & security' tagline='Manage how you sign in to Clipify'>
			<div className='mt-4 w-full'>
				<SecuritySettingsPanel standalone />
			</div>
		</DashboardNavbar>
	);
}
