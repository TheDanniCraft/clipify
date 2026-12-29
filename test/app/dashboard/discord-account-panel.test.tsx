import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const [read, connect, disconnect, notify] = [jest.fn(), jest.fn(), jest.fn(), jest.fn()];
jest.mock("@heroui/react", () => {
	const fixture = jest.requireActual("../../__mocks__/heroui-react.cjs");
	fixture.Card.Description = function MockDescription({ children }: any) {
		return <p>{children}</p>;
	};
	return fixture;
});
jest.mock("@/app/actions/discord-account", () => ({ readDiscordAccount: () => read(), connectDiscordAccount: () => connect(), disconnectDiscordAccount: () => disconnect() }));
jest.mock("@lib/toast", () => ({ notify: (...args: unknown[]) => notify(...args) }));
function MockConfirmModal({ isOpen, confirmLabel, onConfirm }: any) {
	return isOpen ? <button onClick={() => void onConfirm()}>Confirm {confirmLabel}</button> : null;
}
jest.mock("@components/confirmModal", () => ({ __esModule: true, default: (props: any) => <MockConfirmModal {...props} /> }));
import DiscordAccountPanel from "@/app/dashboard/settings/discord-account-panel";

beforeEach(() => {
	for (const mock of [read, connect, disconnect, notify]) mock.mockReset();
	window.history.replaceState(null, "", "/dashboard/settings?tab=connections");
});

it("stays hidden where the bot is not set up", async () => {
	read.mockResolvedValue({ available: false, linked: false });
	const { container } = render(<DiscordAccountPanel />);
	await waitFor(() => expect(read).toHaveBeenCalled());
	expect(container.textContent).toBe("");
});

it("explains why linking failed and lets the person try again", async () => {
	window.history.replaceState(null, "", "/dashboard/settings?tab=connections&discord=failed&error=account_already_linked_to_different_user");
	read.mockResolvedValue({ available: true, linked: false });
	connect.mockResolvedValue({ success: false, error: "Discord is not available right now." });
	render(<DiscordAccountPanel />);
	fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
	expect(notify).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("another Clipify login") }));
	expect(window.location.search).toBe("?tab=connections");
	await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ description: "Discord is not available right now." })));
});

it("disconnects only after a confirmation and keeps the link when that fails", async () => {
	window.history.replaceState(null, "", "/dashboard/settings?tab=connections&discord=linked");
	read.mockResolvedValue({ available: true, linked: true });
	disconnect.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ success: true });
	render(<DiscordAccountPanel />);
	fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
	expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Discord linked" }));
	expect(disconnect).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Confirm Disconnect" }));
	await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Discord could not be disconnected" })));
	fireEvent.click(screen.getByRole("button", { name: "Confirm Disconnect" }));
	expect(await screen.findByRole("button", { name: "Connect" })).toBeTruthy();
});

it("offers another try when the connection cannot be loaded", async () => {
	read.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ available: true, linked: false });
	render(<DiscordAccountPanel />);
	fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
	expect(await screen.findByRole("button", { name: "Connect" })).toBeTruthy();
});
