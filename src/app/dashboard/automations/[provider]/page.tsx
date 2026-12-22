import { notFound, redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import { availableAutopostProviders } from "@/auth/autopost-providers";
import { autopostProviderSchema } from "@lib/autopost";
import DashboardNavbar from "@components/dashboardNavbar";
import AutopostPlatformEditor from "@components/automations/autopostPlatformEditor";

export default async function AutomationPlatformPage({ params }: { params: Promise<{ provider: string }> }) {
	const provider = autopostProviderSchema.safeParse((await params).provider);
	if (!provider.success || !availableAutopostProviders()[provider.data]) notFound();
	const user = await validateAuth();
	if (!user) redirect("/logout");
	return (
		<DashboardNavbar user={user} title='Automations' tagline='Let Clipify handle repeatable work after your streams'>
			<AutopostPlatformEditor key={`${user.id}:${provider.data}`} user={user} provider={provider.data} />
		</DashboardNavbar>
	);
}
