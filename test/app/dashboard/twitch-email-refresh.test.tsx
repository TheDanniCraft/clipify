import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import TwitchEmailRefresh, { TwitchEmailRefreshResult } from "@/app/dashboard/settings/twitch-email-refresh";

const requestCode = jest.fn();
const confirmCode = jest.fn();
const linkSocial = jest.fn();
const notify = jest.fn();
jest.mock("@/app/actions/account-security", () => ({ requestCurrentEmailChangeCode: () => requestCode(), confirmTwitchEmailRefresh: (code: string) => confirmCode(code) }));
jest.mock("@/auth/client", () => ({ authClient: { linkSocial: (...args: unknown[]) => linkSocial(...args) } }));
jest.mock("@lib/toast", () => ({ notify: (...args: unknown[]) => notify(...args) }));
jest.mock("@components/controlledModal", () => ({ __esModule: true, default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div role='dialog'>{children}</div> : null) }));

jest.mock("@heroui/react", () => {
	const InputOTP = Object.assign(({ value, onChange }: { value: string; onChange: (value: string) => void }) => <input value={value} onChange={(event) => onChange(event.target.value)} />, { Group: () => null, Slot: () => null });
	return new Proxy(jest.requireActual("@heroui/react"), { get: (library, name) => (name === "InputOTP" ? InputOTP : library[name]) });
});

beforeEach(() => {
	jest.clearAllMocks();
	requestCode.mockResolvedValue(undefined);
	confirmCode.mockResolvedValue({ success: true });
	linkSocial.mockResolvedValue({ error: null });
	window.history.replaceState(null, "", "/dashboard/settings/security");
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

async function enterCode() {
	render(<TwitchEmailRefresh currentEmail='me@example.com' />);
	press("Refresh from Twitch");
	expect(screen.getByRole("dialog")).toHaveTextContent("we send a code to me@example.com");
	press("Send code");
	fireEvent.change(await screen.findByRole("textbox"), { target: { value: "123456" } });
	press("Continue to Twitch");
}

test("confirms the current email before opening Twitch", async () => {
	await enterCode();
	await waitFor(() => expect(linkSocial).toHaveBeenCalledWith({ provider: "twitch", callbackURL: "/dashboard/settings/security?twitchEmail=updated", errorCallbackURL: "/dashboard/settings/security?twitchEmail=failed", additionalData: { emailRefresh: true }, additionalParams: { force_verify: "true" } }));
	expect(confirmCode).toHaveBeenCalledWith("123456");
});

test("a wrong code does not open Twitch", async () => {
	confirmCode.mockResolvedValue({ success: false });
	await enterCode();
	expect(await screen.findByRole("alert")).toHaveTextContent("That code did not work");
	expect(screen.getByRole("textbox")).toHaveValue("");
	expect(linkSocial).not.toHaveBeenCalled();
});

test("retries Twitch without asking for the used code again", async () => {
	linkSocial.mockResolvedValueOnce({ error: { message: "denied" } });
	await enterCode();
	expect(await screen.findByRole("alert")).toHaveTextContent("Twitch could not be opened");
	press("Continue to Twitch");
	await waitFor(() => expect(linkSocial).toHaveBeenCalledTimes(2));
	expect(confirmCode).toHaveBeenCalledTimes(1);
});

test("a code that cannot be sent keeps the dialog usable", async () => {
	requestCode.mockRejectedValue(new Error("offline"));
	render(<TwitchEmailRefresh currentEmail='me@example.com' />);
	press("Refresh from Twitch");
	press("Send code");
	expect(await screen.findByRole("alert")).toHaveTextContent("could not be sent");
	expect(screen.getByRole("button", { name: "Send code" })).toBeEnabled();
	press("Cancel");
	expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test.each([
	["email_in_use", "Another Clipify login already uses", true],
	["twitch_account_mismatch", "a different Twitch account", true],
	["email_not_verified", "Verify your email address", true],
	["email_unchanged", "already matches Twitch", false],
	["email_refresh_expired", "Please start again", false],
	["access_denied", "You canceled", false],
	["unable_to_link_account", "could not be completed", false],
])("explains %s", async (error, text, stays) => {
	window.history.replaceState(null, "", `/dashboard/settings/security?twitchEmail=failed&error=${error}`);
	render(<TwitchEmailRefreshResult />);
	if (stays) expect(await screen.findByRole("alert")).toHaveTextContent(text);
	else await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining(text) })));
	expect(window.location.search).toBe("");
});

test("reports an updated email once", async () => {
	window.history.replaceState(null, "", "/dashboard/settings/security?twitchEmail=updated");
	render(<TwitchEmailRefreshResult />);
	await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Email updated" })));
	expect(window.location.search).toBe("");
});
