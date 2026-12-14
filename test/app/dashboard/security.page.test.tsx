import { render, screen } from "@testing-library/react";
import SecuritySettingsPage from "@/app/dashboard/settings/security/page";

const getUser = jest.fn();
jest.mock("@/auth/navigation-user", () => ({ getDashboardNavbarUser: () => getUser() }));
jest.mock("next/navigation", () => ({
	redirect: (path: string) => {
		throw new Error(`REDIRECT ${path}`);
	},
}));
jest.mock("@components/dashboardNavbar", () => ({ __esModule: true, default: ({ title, children }: { title: string; children: React.ReactNode }) => <main aria-label={title}>{children}</main> }));
jest.mock("@/app/dashboard/settings/security-panel", () => ({ __esModule: true, default: ({ standalone }: { standalone?: boolean }) => <p>{standalone ? "Own page" : "Embedded"}</p> }));

test("opens for any signed-in person", async () => {
	getUser.mockResolvedValue({ id: "member" });
	render(await SecuritySettingsPage());
	expect(screen.getByRole("main", { name: "Sign-in & security" })).toHaveTextContent("Own page");
});

test("asks a signed-out person to sign in and come back", async () => {
	getUser.mockResolvedValue(null);
	await expect(SecuritySettingsPage()).rejects.toThrow("REDIRECT /login?returnUrl=%2Fdashboard%2Fsettings%2Fsecurity");
});
