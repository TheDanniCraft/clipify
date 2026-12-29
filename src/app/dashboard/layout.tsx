import DashboardShell from "@components/dashboardShell";
import { authorizeCreatorOperation } from "@/auth/authorize-operation";
import { PERMISSIONS, type Permission } from "@/auth/permissions";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { getDashboardNavbarUser } from "@/auth/navigation-user";
import { getVerifiedSessionPrincipal } from "@/auth/session-principal";
import { availableAutopostProviders } from "@/auth/autopost-providers";
import { autopostProvidersFor } from "@/auth/autopost-access";
import { autopostProviders } from "@lib/autopost";
import { validateAuth } from "@actions/auth";
import { UserTourProvider } from "@components/user-tour/provider";
import SentryFeedbackWidget from "@components/SentryFeedbackWidget";
import { getUserTourProgress } from "@actions/userTour";
import DashboardBillingNotice from "@components/dashboardBillingNotice";
import { findOverdueProSubscription } from "@lib/overdueSubscription";
import { getTrialEndingNotice, type BillingNotice } from "@lib/billingNotice";
import DashboardContentHost from "@components/dashboardContentHost";
import { getPendingDashboardContent } from "@lib/dashboardContent";
import MigrationBanner from "@components/migrationBanner";
import DashboardNoticeProvider from "@components/dashboardNotice";
import { getMigrationNotice } from "@lib/billingMigrationNotice";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
	await connection();
	const creator = await validateAuth();
	const user = creator || (await getDashboardNavbarUser());
	const grant = creator ? await authorizeCreatorOperation({ creatorId: creator.id, resourceOwnerId: creator.id, permission: "creator:read" }) : null;
	const principal = creator ? await getVerifiedSessionPrincipal() : null;
	const available = principal ? await autopostProvidersFor(principal.authUserId) : availableAutopostProviders();
	const needed: Permission[] = ["creator:read", "overlay:read", "overlay:create", "overlay:update", "playlist:read", "gallery:read", "runner:read", "account:read", "member:read", "billing:read", "subscription:manage"];
	const permissions: Permission[] = grant?.allowed && grant.accessPath === "owner" ? [...PERMISSIONS] : creator ? (await Promise.all(needed.map(async (permission) => ({ permission, result: await authorizeCreatorOperation({ creatorId: creator.id, resourceOwnerId: creator.id, permission }) })))).filter((item) => item.result.allowed).map((item) => item.permission) : [];
	const billingOwner = creator && grant?.allowed && grant.accessPath === "owner" && !creator.adminView?.active ? creator : undefined;
	const [items, guide, overdue, migrationNotice] = await Promise.all([creator ? getPendingDashboardContent(creator) : Promise.resolve([]), creator ? getUserTourProgress(creator.id) : Promise.resolve(null), billingOwner ? findOverdueProSubscription(billingOwner.id) : Promise.resolve(undefined), billingOwner ? getMigrationNotice(billingOwner.id).catch(() => null) : Promise.resolve(null)]);
	const migrationBanner = migrationNotice ? <MigrationBanner notice={migrationNotice} /> : null;
	const content = user ? (
		<DashboardShell key={user.id} creatorId={user.id} permissions={permissions} isAdmin={user.role === "admin" && !user.adminView?.active} automationProviders={autopostProviders.filter((provider) => available[provider])} showClipped={Boolean(user.adminView?.active) || Boolean(grant?.allowed && grant.accessPath === "owner")}>
			<DashboardNoticeProvider notice={migrationBanner}>{children}</DashboardNoticeProvider>
		</DashboardShell>
	) : (
		children
	);

	const billingNotice: BillingNotice | null = overdue ? { kind: "overdue", period: (overdue.period ?? overdue.createdAt).toISOString() } : billingOwner?.entitlements?.reverseTrialActive ? getTrialEndingNotice(billingOwner.entitlements.trialEndsAt) : null;
	return (
		<>
			<SentryFeedbackWidget />
			{user && guide ? (
				<Suspense fallback={content}>
					<UserTourProvider key={user.id} accountId={user.id} setupAvailable={permissions.includes("overlay:create") && permissions.includes("overlay:update")} initialProgress={guide.progress} importLegacy={guide.importLegacy} dashboardContent={items} billingNotice={billingNotice} appearanceAvailable={Boolean(creator && (creator.entitlements?.effectivePlan ?? creator.plan) === "pro")} upgradeUser={creator && permissions.includes("subscription:manage") ? creator : undefined}>
						{content}
					</UserTourProvider>
				</Suspense>
			) : (
				<>
					<DashboardBillingNotice notice={billingNotice} user={billingOwner}>
						<DashboardContentHost items={items} />
					</DashboardBillingNotice>
					{content}
				</>
			)}
		</>
	);
}
