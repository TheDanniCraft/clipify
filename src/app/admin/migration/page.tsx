import { notFound } from "next/navigation";
import { validateAdminAuth } from "@actions/auth";
import DashboardNavbar from "@components/dashboardNavbar";
import MigrationAdmin from "./migration-admin";

export const dynamic = "force-dynamic";

export default async function MigrationAdminPage() {
	const user = await validateAdminAuth(true);
	if (!user) notFound();
	return (
		<DashboardNavbar user={user} title='Payment migration' tagline='Move Stripe subscribers to Creem and retire Stripe'>
			<MigrationAdmin />
		</DashboardNavbar>
	);
}
