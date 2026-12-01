jest.mock("@heroui/react", () => require("../../support/mcp/heroui-fixture").components);
jest.mock("@/app/auth/mcp/consent/CallbackHandoff", () => ({ CallbackHandoff: ({ authorized, callbackUrl }: { authorized: boolean; callbackUrl: string }) => <h1 data-callback={callbackUrl}>{authorized ? "Authorization successful" : "Authorization declined"}</h1> }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IdentityConsentForm } from "@/app/auth/mcp/consent/IdentityConsentForm";

const account = { name: "Actor Name", email: "actor@example.test", image: null };

function renderForm(action: jest.Mock, navigate = jest.fn()) {
	render(<IdentityConsentForm clientName='Babbler Awards' account={account} action={action} navigate={navigate} />);
	return navigate;
}

test("explains the sign-in and shows the signed-in account without creator choices", () => {
	renderForm(jest.fn());
	expect(screen.getByRole("heading", { name: "Sign in to Babbler Awards" })).toBeInTheDocument();
	expect(screen.getByText("Actor Name")).toBeInTheDocument();
	expect(screen.getByText("actor@example.test")).toBeInTheDocument();
	expect(screen.getByText("AC")).toBeInTheDocument();
	expect(screen.getByText(/gets no access to your creators/)).toBeInTheDocument();
	expect(screen.queryByText(/Choose a creator/)).not.toBeInTheDocument();
});

test.each([
	["Continue", "true", true],
	["Cancel", "false", false],
])("%s submits accept=%s and returns to the app", async (button, accept, authorized) => {
	const callbackUrl = `https://awards.example/api/auth/callback/clipify?${authorized ? "code=fixture" : "error=access_denied"}`;
	const action = jest.fn().mockResolvedValue({ callbackUrl, authorized });
	const navigate = renderForm(action);
	fireEvent.click(screen.getByRole("button", { name: button }));
	await screen.findByRole("heading", { name: authorized ? "Authorization successful" : "Authorization declined" });
	expect(action.mock.calls[0][0].get("accept")).toBe(accept);
	expect(navigate).toHaveBeenCalledWith(callbackUrl);
});

test("returns through the browser location by default", async () => {
	const callbackUrl = new URL("#signed-in", window.location.href).href;
	render(<IdentityConsentForm clientName='Babbler Awards' account={account} action={jest.fn().mockResolvedValue({ callbackUrl, authorized: true })} />);
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() => expect(window.location.hash).toBe("#signed-in"));
});

test("falls back to the submitted choice when the result omits it", async () => {
	const navigate = renderForm(jest.fn().mockResolvedValue({ callbackUrl: "http://localhost:4000/callback?code=fixture" }));
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await screen.findByRole("heading", { name: "Authorization successful" });
	expect(navigate).toHaveBeenCalledWith("http://localhost:4000/callback?code=fixture");
});

test.each(["javascript:alert(1)", "not a url", "http://example.com/callback"])("never navigates to an unsafe callback %s", async (callbackUrl) => {
	const navigate = renderForm(jest.fn().mockResolvedValue({ callbackUrl, authorized: true }));
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await screen.findByRole("heading", { name: "Authorization successful" });
	expect(navigate).not.toHaveBeenCalled();
});

test("shows returned errors and keeps the user on the page", async () => {
	const navigate = renderForm(jest.fn().mockResolvedValue({ error: "Sign-in could not be completed. Start again from the app." }));
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Start again from the app."));
	expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
	expect(navigate).not.toHaveBeenCalled();
});

test("unexpected failures show generic recovery without internal details", async () => {
	renderForm(jest.fn().mockRejectedValue(new Error("private-host")));
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Try again"));
	expect(screen.queryByText(/private-host/)).not.toBeInTheDocument();
});

test("a result without callback or error leaves the form in place", async () => {
	const action = jest.fn().mockResolvedValue({});
	renderForm(action);
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() => expect(action).toHaveBeenCalled());
	expect(screen.getByRole("heading", { name: "Sign in to Babbler Awards" })).toBeInTheDocument();
});
