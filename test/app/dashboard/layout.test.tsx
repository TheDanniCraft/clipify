const navbarIdentity = jest.fn();
const migrationNotice = jest.fn();
const providersFor = jest.fn();
jest.mock("@/auth/session-principal", () => ({ getVerifiedSessionPrincipal: async () => ({ kind: "session", authUserId: "person" }) }));
jest.mock("@/auth/autopost-access", () => ({ autopostProvidersFor: (...args: unknown[]) => providersFor(...args) }));
jest.mock("@/auth/navigation-user", () => ({ getDashboardNavbarUser: () => navbarIdentity() }));
jest.mock("@actions/userTour", () => ({ getUserTourProgress: async () => ({ progress: { version: 2, completed: [], skipped: [], active: null, minimized: false }, importLegacy: false }) }));
jest.mock("@lib/overdueSubscription", () => ({ findOverdueProSubscription: async () => undefined }));
jest.mock("@lib/billingMigrationNotice", () => ({ getMigrationNotice: (...args: unknown[]) => migrationNotice(...args) }));
jest.mock("@components/user-tour/provider", () => ({
	UserTourProvider: ({ children, accountId, dashboardContent, upgradeUser }: { children: React.ReactNode; accountId: string; dashboardContent: unknown[]; upgradeUser?: { id: string } }) => (
		<div data-testid='user-tour' data-account={accountId} data-upgrade-account={upgradeUser?.id}>
			{children}
			<span>{`dashboard-content:${dashboardContent.length}`}</span>
		</div>
	),
}));
import React from "react";
import { render, screen } from "@testing-library/react";
import { DashboardNoticeContext } from "@components/dashboardNotice";

const validateAuth = jest.fn();
const getPendingDashboardContent = jest.fn();
const connection = jest.fn();

jest.mock("next/server", () => ({
	connection: (...args: unknown[]) => connection(...args),
}));

jest.mock("@actions/auth", () => ({
	validateAuth: (...args: unknown[]) => validateAuth(...args),
}));

jest.mock("@lib/dashboardContent", () => ({
	getPendingDashboardContent: (...args: unknown[]) => getPendingDashboardContent(...args),
}));

jest.mock("@components/dashboardContentHost", () => ({
	__esModule: true,
	default: ({ items }: { items: unknown[] }) => <div>{`dashboard-content:${items.length}`}</div>,
}));

jest.mock("@components/SentryFeedbackWidget", () => ({
	__esModule: true,
	default: () => <div>feedback-widget</div>,
}));

describe("app/dashboard/layout", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		migrationNotice.mockResolvedValue(null);
		authorize.mockResolvedValue({ allowed: true, accessPath: "owner" });
	});

	it("mounts feedback for every dashboard page", async () => {
		const user = { id: "user-1" };
		validateAuth.mockResolvedValue(user);
		getPendingDashboardContent.mockResolvedValue([{ id: "item-1" }]);
		const DashboardLayout = (await import("@/app/dashboard/layout")).default;

		render(await DashboardLayout({ children: <div>playlist-page</div> }));

		expect(screen.getByText("feedback-widget")).toBeInTheDocument();
		expect(screen.getByText("dashboard-content:1")).toBeInTheDocument();
		expect(screen.getByText("playlist-page")).toBeInTheDocument();
		expect(connection).toHaveBeenCalledTimes(1);
		expect(getPendingDashboardContent).toHaveBeenCalledWith(user);
		expect(screen.getByTestId("user-tour")).toHaveAttribute("data-upgrade-account", user.id);
		expect(screen.getByTestId("shell")).toHaveAttribute("data-clipped", "true");
	});
});

const authorize = jest.fn();
beforeEach(() => providersFor.mockResolvedValue({ discord: true, youtube: false, tiktok: true, instagram: false }));
jest.mock("@/auth/authorize-operation", () => ({ authorizeCreatorOperation: (...args: unknown[]) => authorize(...args) }));
jest.mock("@components/dashboardShell", () => ({
	__esModule: true,
	default: ({ children, creatorId, permissions, showClipped, automationProviders }: { children: React.ReactNode; creatorId: string; permissions: string[]; showClipped: boolean; automationProviders: string[] }) => (
		<div data-testid='shell' data-creator={creatorId} data-permissions={permissions.join(",")} data-clipped={showClipped} data-automations={automationProviders.join(",")}>
			{children}
		</div>
	),
}));
it("filters navigation using each permission for a delegated account", async () => {
	validateAuth.mockResolvedValue({ id: "delegated" });
	getPendingDashboardContent.mockResolvedValue([]);
	authorize.mockImplementation(async ({ permission }: { permission: string }) => ({ allowed: permission === "playlist:read", accessPath: "membership" }));
	const Layout = (await import("@/app/dashboard/layout")).default;
	render(await Layout({ children: <div>Delegated editor</div> }));
	expect(screen.getByTestId("shell")).toHaveAttribute("data-permissions", "playlist:read");
	expect(screen.getByTestId("shell")).toHaveAttribute("data-creator", "delegated");
	// Which platforms are open depends on the person, not on the creator they work on.
	expect(providersFor).toHaveBeenCalledWith("person");
	expect(screen.getByTestId("shell")).toHaveAttribute("data-automations", "discord,tiktok");
	expect(screen.getByTestId("shell")).toHaveAttribute("data-clipped", "false");
	expect(screen.getByTestId("user-tour")).not.toHaveAttribute("data-upgrade-account");
});
it("keeps unauthenticated content outside the creator shell", async () => {
	validateAuth.mockResolvedValue(false);
	const Layout = (await import("@/app/dashboard/layout")).default;
	render(await Layout({ children: <div>Public content</div> }));
	expect(screen.getByText("Public content")).toBeInTheDocument();
	expect(screen.queryByTestId("shell")).not.toBeInTheDocument();
});

it("retains the sidebar and account switcher for email-only agency members", async () => {
	validateAuth.mockResolvedValue(false);
	navbarIdentity.mockResolvedValue({ id: "agency-member", username: "Agency owner" });
	const Layout = (await import("@/app/dashboard/layout")).default;
	render(await Layout({ children: <p>Agency recovery</p> }));
	expect(screen.getByTestId("shell")).toHaveAttribute("data-creator", "agency-member");
	expect(screen.getByTestId("shell")).toHaveAttribute("data-permissions", "");
	expect(screen.getByText("Agency recovery")).toBeVisible();
});

describe("subscription migration notice", () => {
	const NoticeSlot = () => <div data-testid='notice-slot'>{React.useContext(DashboardNoticeContext)}</div>;
	const notice = { kind: "migrate", cutoffAt: null, bonusDays: 14, legacyPrice: true, daysLeft: null };
	async function renderLayout(user: Record<string, unknown>) {
		validateAuth.mockResolvedValue(user);
		getPendingDashboardContent.mockResolvedValue([]);
		const Layout = (await import("@/app/dashboard/layout")).default;
		render(await Layout({ children: <NoticeSlot /> }));
	}
	beforeEach(() => {
		jest.clearAllMocks();
		authorize.mockResolvedValue({ allowed: true, accessPath: "owner" });
	});

	it("hands the notice to the dashboard for the account owner", async () => {
		migrationNotice.mockResolvedValue(notice);
		await renderLayout({ id: "owner" });
		expect(migrationNotice).toHaveBeenCalledWith("owner");
		expect(screen.getByTestId("notice-slot")).toHaveTextContent("Keep your current price and get 14 extra days of Pro for free.");
	});

	it("keeps the dashboard usable when the notice cannot be loaded", async () => {
		migrationNotice.mockRejectedValue(new Error("database unavailable"));
		await renderLayout({ id: "owner" });
		expect(migrationNotice).toHaveBeenCalledWith("owner");
		expect(screen.getByTestId("notice-slot")).toBeEmptyDOMElement();
	});

	it("does not load the notice while an admin views the account", async () => {
		await renderLayout({ id: "owner", adminView: { active: true } });
		expect(migrationNotice).not.toHaveBeenCalled();
		expect(screen.getByTestId("notice-slot")).toBeEmptyDOMElement();
	});
});
