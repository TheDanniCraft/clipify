import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import TwitchConnection from "@/app/dashboard/settings/twitch-connection";

const listLinkedAccounts = jest.fn();
const linkSocial = jest.fn();
const notify = jest.fn();
jest.mock("@/app/actions/account-security", () => ({ listLinkedAccounts: () => listLinkedAccounts() }));
const signInSocial = jest.fn();
jest.mock("@/auth/client", () => ({ authClient: { getSession: async () => ({ data: { user: { email: "owner@example.com", emailVerified: true } } }), linkSocial: (...args: unknown[]) => linkSocial(...args), signIn: { social: (...args: unknown[]) => signInSocial(...args) }, emailOtp: { sendVerificationOtp: jest.fn() } } }));
jest.mock("@lib/toast", () => ({ notify: (...args: unknown[]) => notify(...args) }));
jest.mock("@components/controlledModal", () => ({ __esModule: true, default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div role='dialog'>{children}</div> : null) }));
beforeEach(() => {
	jest.clearAllMocks();
	listLinkedAccounts.mockResolvedValue({ data: [], error: null });
	linkSocial.mockResolvedValue({ error: null });
	window.history.replaceState(null, "", "/dashboard/settings/security");
});

async function openConfirmation() {
	render(<TwitchConnection />);
	fireEvent.click(await screen.findByRole("button", { name: "Connect Twitch" }));
	return within(screen.getByRole("dialog"));
}

test("says what connecting does before Twitch opens", async () => {
	const dialog = await openConfirmation();
	for (const text of [/Pro trial starts right away/, /public creator page with your Twitch name/, /Product emails are switched on/, /can't be disconnected afterwards/]) expect(dialog.getByText(text)).toBeInTheDocument();
	expect(linkSocial).not.toHaveBeenCalled();
	fireEvent.click(dialog.getByRole("button", { name: "Connect Twitch" }));
	await waitFor(() => expect(linkSocial).toHaveBeenCalledWith({ provider: "twitch", callbackURL: "/dashboard/settings/security?twitch=connected", errorCallbackURL: "/dashboard/settings/security?twitch=failed", additionalParams: { force_verify: "true" } }));
});

test("canceling connects nothing", async () => {
	const dialog = await openConfirmation();
	fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	expect(linkSocial).not.toHaveBeenCalled();
});

test.each(["returned", "thrown"])("allows retry after a %s start failure", async (mode) => {
	if (mode === "thrown") linkSocial.mockRejectedValueOnce(new Error("network"));
	else linkSocial.mockResolvedValueOnce({ error: { message: "denied" } });
	const dialog = await openConfirmation();
	fireEvent.click(dialog.getByRole("button", { name: "Connect Twitch" }));
	expect(await screen.findByRole("alert")).toHaveTextContent("Twitch could not be opened");
	expect(dialog.getByRole("button", { name: "Connect Twitch" })).toBeEnabled();
});

test("a login with Twitch shows it as connected", async () => {
	window.history.replaceState(null, "", "/dashboard/settings/security?twitch=connected");
	listLinkedAccounts.mockResolvedValue({ data: [{ providerId: "twitch" }], error: null });
	render(<TwitchConnection />);
	expect(await screen.findByText("Connected")).toBeInTheDocument();
	expect(screen.queryByRole("button", { name: "Connect Twitch" })).not.toBeInTheDocument();
	expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Twitch connected" }));
	expect(window.location.search).toBe("");
});

test.each([
	["account_already_linked_to_different_user", "It already has its own email on Clipify. Sign in with that email instead.", true],
	["twitch_already_connected", "already uses another Twitch account", false],
	["access_denied", "You canceled on Twitch", false],
	["twitch_setup_failed", "Nothing was changed. Please try again.", false],
])("explains %s and allows another attempt", async (error, text, stays) => {
	window.history.replaceState(null, "", `/dashboard/settings/security?twitch=failed&error=${error}&error_description=x`);
	render(<TwitchConnection />);
	if (stays) expect(await screen.findByRole("alert")).toHaveTextContent(text);
	else await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining(text) })));
	expect(notify).toHaveBeenCalledTimes(stays ? 0 : 1);
	expect(await screen.findByRole("button", { name: "Connect Twitch" })).toBeEnabled();
	expect(window.location.search).toBe("");
});

test("asks for a fresh sign-in before joining another login, then reopens the dialog", async () => {
	window.history.replaceState(null, "", "/dashboard/settings/security?twitch=failed&error=reauthentication_required");
	const { unmount } = render(<TwitchConnection />);
	const dialog = within(await screen.findByRole("dialog"));
	expect(dialog.getByText("Sign in again to continue")).toBeInTheDocument();
	expect(await dialog.findByRole("button", { name: "Send code by email" })).toBeEnabled();
	fireEvent.click(dialog.getByRole("button", { name: "Continue with Twitch" }));
	await waitFor(() => expect(signInSocial).toHaveBeenCalledWith(expect.objectContaining({ callbackURL: "/dashboard/settings/security?twitch=reauthenticated" })));
	unmount();
	window.history.replaceState(null, "", "/dashboard/settings/security?twitch=reauthenticated");
	render(<TwitchConnection />);
	expect(within(await screen.findByRole("dialog")).getByText("Connect Twitch?")).toBeInTheDocument();
	expect(window.location.search).toBe("");
});

test("says the channel comes along when this Twitch account already has its own login", async () => {
	const dialog = await openConfirmation();
	expect(dialog.getByText(/Your channel and settings come with you/)).toBeInTheDocument();
});

test.each(["returned", "thrown"])("retries loading after a %s failure", async (mode) => {
	if (mode === "thrown") listLinkedAccounts.mockRejectedValueOnce(new Error("offline"));
	else listLinkedAccounts.mockResolvedValueOnce({ data: null, error: "FAILED" });
	render(<TwitchConnection />);
	fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
	expect(await screen.findByRole("button", { name: "Connect Twitch" })).toBeInTheDocument();
});
