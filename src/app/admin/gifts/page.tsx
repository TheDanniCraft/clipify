import { notFound } from "next/navigation";
import { validateAdminAuth } from "@actions/auth";
import { getAdminGifts } from "@actions/giftsAdmin";
import DashboardNavbar from "@components/dashboardNavbar";
import { resolveCreemDisplayPrices } from "@/server/creem/catalog";
import GiftsAdmin from "./gifts-admin";

export const dynamic = "force-dynamic";

export default async function GiftsAdminPage() {
	const user = await validateAdminAuth(true);
	if (!user) notFound();
	const [gifts, prices] = await Promise.all([getAdminGifts(), resolveCreemDisplayPrices()]);
	return (
		<DashboardNavbar user={user} title='Gift links' tagline='Give Pro to one person or to everyone with the link'>
			<GiftsAdmin initialGifts={gifts} adminName={user.username} monthlyPrice={prices.monthly.formatted} />
		</DashboardNavbar>
	);
}
