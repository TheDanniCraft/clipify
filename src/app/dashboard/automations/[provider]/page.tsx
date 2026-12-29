import { notFound, redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import { getVerifiedSessionPrincipal } from "@/auth/session-principal";
import { autopostProvidersFor } from "@/auth/autopost-access";
import { autopostProviderSchema } from "@lib/autopost";
import DashboardNavbar from "@components/dashboardNavbar";
import AutopostPlatformEditor from "@components/automations/autopostPlatformEditor";

export default async function AutomationPlatformPage({ params }: { params: Promise<{ provider: string }> }) {
	const provider = autopostProviderSchema.safeParse((await params).provider);
	if (!provider.success) notFound();
	const user = await validateAuth();
	const principal = user && (await getVerifiedSessionPrincipal());
	if (!principal) redirect("/logout");
	if (!(await autopostProvidersFor(principal.authUserId))[provider.data]) notFound();
	return (
		<DashboardNavbar user={user} title='Automations' tagline='Let Clipify handle repeatable work after your streams'>
			<AutopostPlatformEditor key={`${user.id}:${provider.data}`} user={user} provider={provider.data} />
		</DashboardNavbar>
	);
}
