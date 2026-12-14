import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EditorSignIn from "@/app/login/editor/EditorSignIn";
import EditorLogin from "@/app/login/editor/page";
import { authClient } from "@/auth/client";
import { getAuthSession } from "@/auth/session";

const addToast = jest.fn();
jest.mock("@lib/toast", () => ({ notify: (...args: unknown[]) => addToast(...args) }));
const mockRouter = { replace: jest.fn(), refresh: jest.fn() };
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter, redirect: (path: string) => mockRedirect(path) }));
const mockRedirect = jest.fn((path: string) => {
	throw new Error(`REDIRECT ${path}`);
});
const mockResolveTeamSignIn = jest.fn();
jest.mock("@/auth/team-sign-in", () => ({ resolveTeamSignIn: (...args: unknown[]) => mockResolveTeamSignIn(...args) }));
jest.mock("@/auth/session", () => ({ getAuthSession: jest.fn() }));
jest.mock("@/auth/client", () => ({
	authClient: {
		emailOtp: { sendVerificationOtp: jest.fn() },
		signIn: { emailOtp: jest.fn(), social: jest.fn() },
		signOut: jest.fn(),
		organization: { list: jest.fn(), setActive: jest.fn() },
	},
}));
jest.mock("@heroui/react", () => {
	const Container = ({ children }: React.PropsWithChildren) => <div>{children}</div>;
	const Option = ({ id, textValue }: { id: string; textValue: string }) => <option value={id}>{textValue}</option>;
	function options(children: React.ReactNode): React.ReactNode[] {
		return React.Children.toArray(children).flatMap((child) => {
			if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return [];
			return child.type === Option ? [child] : options(child.props.children);
		});
	}
	return {
		Alert: Object.assign(({ children }: React.PropsWithChildren) => <div role='alert'>{children}</div>, { Indicator: () => null, Content: Container, Title: Container, Description: Container }),
		Separator: () => null,
		Avatar: Object.assign(Container, { Image: () => null, Fallback: Container }),
		ListBox: Object.assign(Container, { Item: Option, ItemIndicator: () => null }),
		Select: Object.assign(
			({ children, value, onChange, isDisabled }: React.PropsWithChildren<{ value: string | null; onChange: (value: string) => void; isDisabled?: boolean }>) => (
				<select aria-label='Workspace' value={value ?? ""} disabled={isDisabled} onChange={(event) => onChange(event.target.value)}>
					<option value=''>Select a workspace</option>
					{options(children)}
				</select>
			),
			{ Trigger: Container, Value: () => null, Indicator: () => null, Popover: Container },
		),
		Card: Object.assign(Container, { Header: Container, Title: Container, Description: Container, Content: Container, Footer: Container }),
		Button: ({ children, onPress, isDisabled, type }: React.PropsWithChildren<{ onPress?: () => void; isDisabled?: boolean; type?: "button" | "submit" }>) => (
			<button type={type ?? "button"} disabled={isDisabled} onClick={onPress}>
				{children}
			</button>
		),
		TextField: Container,
		Label: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
		Input: (props: React.ComponentProps<"input">) => <input aria-label='Email address' {...props} />,
		InputOTP: Object.assign(({ value, onChange, isDisabled }: { value: string; onChange: (value: string) => void; isDisabled?: boolean }) => <input aria-label='Sign-in code' value={value} disabled={isDisabled} onChange={(event) => onChange(event.target.value)} />, { Group: Container, Slot: Container }),
		Link: ({ href, children }: React.PropsWithChildren<{ href: string }>) => <a href={href}>{children}</a>,
		REGEXP_ONLY_DIGITS: "^\\d+$",
	};
});

beforeEach(() => {
	jest.clearAllMocks();
	(getAuthSession as jest.Mock).mockResolvedValue(null);
	(authClient.emailOtp.sendVerificationOtp as jest.Mock).mockResolvedValue({ error: null });
	(authClient.signIn.emailOtp as jest.Mock).mockResolvedValue({ error: null, data: {} });
	(authClient.signIn.social as jest.Mock).mockResolvedValue({ error: null });
	(authClient.organization.list as jest.Mock).mockResolvedValue({ data: [{ id: "creator-workspace", name: "Demo Creator" }], error: null });
	(authClient.organization.setActive as jest.Mock).mockResolvedValue({ error: null });
});

async function requestCode() {
	fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "editor@example.com" } });
	fireEvent.click(screen.getByRole("button", { name: "Send sign-in code" }));
	await screen.findByLabelText("Sign-in code");
}

async function enterCode() {
	await act(async () => {
		fireEvent.change(screen.getByLabelText("Sign-in code"), { target: { value: "123456" } });
		fireEvent.click(screen.getByRole("button", { name: /^Sign in$/ }));
	});
}

test("native OTP login activates an existing workspace and preserves the complete MCP return path", async () => {
	const returnUrl = "/auth/mcp/consent?state=relay&ba_param=one&ba_param=two&sig=signed";
	render(<EditorSignIn signedInEmail={null} returnUrl={returnUrl} />);
	await requestCode();
	expect(authClient.emailOtp.sendVerificationOtp).toHaveBeenCalledWith({ email: "editor@example.com", type: "sign-in" });
	await enterCode();
	await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(returnUrl));
	expect(authClient.signIn.emailOtp).toHaveBeenCalledWith({ email: "editor@example.com", otp: "123456" });
	expect(authClient.organization.setActive).toHaveBeenCalledWith({ organizationId: "creator-workspace" });
});

test("a rejected code never activates a workspace", async () => {
	(authClient.signIn.emailOtp as jest.Mock).mockResolvedValue({ error: { message: "INVALID_OTP" } });
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	await requestCode();
	await enterCode();
	expect(await screen.findByRole("alert")).toHaveTextContent("could not be verified");
	expect(authClient.organization.list).not.toHaveBeenCalled();
	expect(mockRouter.replace).not.toHaveBeenCalled();
});

test("accounts without memberships stay on the page without acquiring creator access", async () => {
	(authClient.organization.list as jest.Mock).mockResolvedValue({ data: [], error: null });
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	await requestCode();
	await enterCode();
	expect(await screen.findByRole("alert")).toHaveTextContent("does not have workspace access");
	expect(authClient.organization.setActive).not.toHaveBeenCalled();
	expect(mockRouter.replace).not.toHaveBeenCalled();
});

test("multiple memberships require choosing a workspace rather than silently selecting one", async () => {
	(authClient.organization.list as jest.Mock).mockResolvedValue({
		data: [
			{ id: "one", name: "First Creator" },
			{ id: "two", name: "Second Creator" },
		],
		error: null,
	});
	render(<EditorSignIn signedInEmail='editor@example.com' returnUrl='/dashboard' />);
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	const picker = await screen.findByRole("combobox", { name: "Workspace" });
	expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
	expect(authClient.organization.setActive).not.toHaveBeenCalled();
	await waitFor(() => expect(picker).toBeEnabled());
	fireEvent.change(picker, { target: { value: "two" } });
	expect(authClient.organization.setActive).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	await waitFor(() => expect(authClient.organization.setActive).toHaveBeenCalledWith({ organizationId: "two" }));
	await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/dashboard"));
});

test("failed membership activation does not navigate", async () => {
	(authClient.organization.setActive as jest.Mock).mockResolvedValue({ error: { message: "ACCESS_DENIED" } });
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	await requestCode();
	await enterCode();
	expect(await screen.findByRole("alert")).toHaveTextContent("could not open this workspace");
	expect(mockRouter.replace).not.toHaveBeenCalled();
});

test("agency editors open the agency dashboard after native membership activation", async () => {
	(authClient.organization.list as jest.Mock).mockResolvedValue({ data: [{ id: "agency-workspace", name: "Demo Agency", metadata: '{"accountType":"agency"}' }], error: null });
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	await requestCode();
	await enterCode();
	await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/dashboard/agency"));
});

test("a failed code delivery keeps the email form usable", async () => {
	(authClient.emailOtp.sendVerificationOtp as jest.Mock).mockRejectedValue(new Error("Network unavailable"));
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "editor@example.com" } });
	fireEvent.click(screen.getByRole("button", { name: "Send sign-in code" }));
	expect(await screen.findByRole("alert")).toBeVisible();
	expect(screen.getByRole("button", { name: "Send sign-in code" })).toBeEnabled();
	expect(authClient.signIn.emailOtp).not.toHaveBeenCalled();
});

test("the native OAuth redirect is not replaced with dashboard navigation", async () => {
	(authClient.signIn.emailOtp as jest.Mock).mockResolvedValue({ data: { redirect: true, url: "/api/auth/oauth2/authorize" }, error: null });
	render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
	await requestCode();
	await enterCode();
	await waitFor(() => expect(authClient.signIn.emailOtp).toHaveBeenCalled());
	expect(authClient.organization.list).not.toHaveBeenCalled();
	expect(mockRouter.replace).not.toHaveBeenCalled();
});

test.each(["//external.example", "/\\external.example", "https://external.example"])("page rejects external return path %s", async (returnUrl) => {
	const page = await EditorLogin({ searchParams: Promise.resolve({ returnUrl }) });
	expect(page.props.returnUrl).toBe("/dashboard");
});

test("signed OAuth reauthentication still presents email login even with an existing session", async () => {
	(getAuthSession as jest.Mock).mockResolvedValue({ user: { email: "existing@example.com" } });
	const page = await EditorLogin({ searchParams: Promise.resolve({ client_id: "client", sig: "signed" }) });
	expect(page.props.signedInEmail).toBeNull();
});

describe("Twitch for team members", () => {
	const twitch = () => screen.getByRole("button", { name: "Continue with Twitch" });

	test("returns to this page with the destination after success and failure", async () => {
		render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard/playlists?sort=new' />);
		fireEvent.click(twitch());
		const page = "/login/editor?returnUrl=%2Fdashboard%2Fplaylists%3Fsort%3Dnew";
		await waitFor(() => expect(authClient.signIn.social).toHaveBeenCalledWith({ provider: "twitch", callbackURL: `${page}&signedIn=twitch`, errorCallbackURL: page }));
		expect(screen.getByRole("link", { name: "Creator? Sign in with Twitch" })).toHaveAttribute("href", "/login?returnUrl=%2Fdashboard%2Fplaylists%3Fsort%3Dnew");
	});

	test("explains the email code first when an email login exists, without showing an address", () => {
		render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' twitchError='account_not_linked' />);
		expect(screen.getByRole("alert")).toHaveTextContent("Sign in with your email, then connect Twitch in settings. Not your email? Change it on Twitch.");
		expect(screen.getByLabelText("Email address")).toHaveValue("");
		expect(document.body).not.toHaveTextContent("@");
	});

	test("keeps the email code step for an invitation Twitch has not verified on the page", () => {
		render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' twitchError='email_not_verified' />);
		expect(screen.getByRole("alert")).toHaveTextContent("Twitch hasn't verified this email yet, so continue with an email code.");
		expect(addToast).not.toHaveBeenCalled();
	});

	test.each([
		["access_denied", "Twitch sign-in was canceled"],
		["anything_else", "Twitch sign-in could not be completed"],
	])("reports %s in a toast and keeps the email code available", (error, title) => {
		render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' twitchError={error} />);
		expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title }));
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Send sign-in code" })).toBeEnabled();
	});

	test.each(["returned", "thrown"])("allows retry after a %s start failure", async (mode) => {
		const social = authClient.signIn.social as jest.Mock;
		if (mode === "thrown") social.mockRejectedValueOnce(new Error("network"));
		else social.mockResolvedValueOnce({ error: { message: "denied" } });
		render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' />);
		fireEvent.click(twitch());
		expect(await screen.findByRole("alert")).toHaveTextContent("could not be started");
		expect(twitch()).toBeEnabled();
	});

	test("keeps a signed app request in this tab", async () => {
		window.history.replaceState({}, "", "/login/editor?client_id=client&sig=signed");
		try {
			render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' oauthAuthorization />);
			fireEvent.click(twitch());
			await waitFor(() => expect(authClient.signIn.social).toHaveBeenCalledWith({ provider: "twitch", callbackURL: "/dashboard", errorCallbackURL: expect.stringMatching(/^\/login\/editor\?oauthRetry=[0-9a-f-]{36}$/) }));
		} finally {
			window.history.replaceState({}, "", "/");
		}
	});

	test("an expired app request is not continued", async () => {
		window.history.replaceState({}, "", "/login/editor?oauthRetry=12345678-1234-1234-1234-123456789012");
		sessionStorage.clear();
		try {
			render(<EditorSignIn signedInEmail={null} returnUrl='/dashboard' oauthAuthorization />);
			fireEvent.click(twitch());
			expect(await screen.findByRole("alert")).toHaveTextContent("This sign-in request expired");
			fireEvent.click(screen.getByRole("link", { name: "Creator? Sign in with Twitch" }));
			expect(screen.getByRole("alert")).toHaveTextContent("This sign-in request expired");
			expect(authClient.signIn.social).not.toHaveBeenCalled();
		} finally {
			window.history.replaceState({}, "", "/");
		}
	});

	test("a finished Twitch sign-in opens the resolved destination", async () => {
		(getAuthSession as jest.Mock).mockResolvedValue({ user: { email: "member@example.com" }, session: {} });
		mockResolveTeamSignIn.mockResolvedValue({ redirectTo: "/dashboard/agency" });
		await expect(EditorLogin({ searchParams: Promise.resolve({ signedIn: "twitch" }) })).rejects.toThrow("REDIRECT /dashboard/agency");
	});

	test("a finished Twitch sign-in without a team workspace open offers the choice", async () => {
		(getAuthSession as jest.Mock).mockResolvedValue({ user: { email: "member@example.com" }, session: {} });
		mockResolveTeamSignIn.mockResolvedValue({
			workspaces: [
				{ id: "own", name: "Own" },
				{ id: "team", name: "Team" },
			],
		});
		render(await EditorLogin({ searchParams: Promise.resolve({ signedIn: "twitch" }) }));
		fireEvent.change(screen.getByRole("combobox", { name: "Workspace" }), { target: { value: "team" } });
		fireEvent.click(screen.getByRole("button", { name: "Continue" }));
		await waitFor(() => expect(authClient.organization.setActive).toHaveBeenCalledWith({ organizationId: "team" }));
		expect(authClient.organization.list).not.toHaveBeenCalled();
	});
});
