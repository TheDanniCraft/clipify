import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UserTourProvider, useUserTour, PreviewTourCheckpoint } from "@components/user-tour/provider";
import { defaultProgress, type GuideProgress } from "@lib/userTour";
jest.mock("@components/dashboardContentHost", () => ({
	__esModule: true,
	default: ({ items, onStartGuide, onDismissGuide, isVisible }: any) =>
		items.length && isVisible && onStartGuide ? (
			<div role='dialog' aria-label='Welcome'>
				<button onClick={onStartGuide}>Start guided tour</button>
				<button onClick={onDismissGuide}>Maybe later</button>
			</div>
		) : null,
}));
const save = jest.fn();
jest.mock("@actions/userTour", () => ({ saveUserTourEvent: (...args: unknown[]) => save(...args) }));
jest.mock("@heroui/react", () => {
	const base = jest.requireActual("../../../__mocks__/heroui-react.cjs");
	const Checkbox = Object.assign(({ isSelected, isIndeterminate, onChange, "aria-label": label }: any) => <input type='checkbox' aria-label={label} aria-checked={isIndeterminate ? "mixed" : isSelected} checked={Boolean(isSelected)} onChange={onChange} />, { Content: base.Checkbox.Content, Control: base.Checkbox.Control, Indicator: base.Checkbox.Indicator });
	const Open = React.createContext(false);
	const Popover = Object.assign(({ isOpen, children }: any) => <Open.Provider value={isOpen}>{children}</Open.Provider>, {
		Content: ({ children }: any) => (React.useContext(Open) ? <div>{children}</div> : null),
		Dialog: ({ children, ...props }: any) => (
			<div role='dialog' data-slot='popover-dialog' {...props}>
				{children}
			</div>
		),
		Heading: base.Label,
	});
	const Circle = Object.assign(
		({ children, value, "aria-label": label }: any) => (
			<div role='progressbar' aria-label={label} aria-valuenow={value}>
				{children}
			</div>
		),
		{ Track: base.ProgressCircle.Track, TrackCircle: base.ProgressCircle.TrackCircle, FillCircle: base.ProgressCircle.FillCircle },
	);
	return new Proxy({ Checkbox, Popover, ProgressCircle: Circle }, { get: (target: any, key) => (key in target ? target[key] : base[key]) });
});
let currentPath = "/dashboard";
const push = jest.fn(),
	track = jest.fn();
jest.mock("next/navigation", () => ({ usePathname: () => currentPath, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push }) }));
jest.mock("@lib/analytics", () => ({ trackEvent: (...args: unknown[]) => track(...args), trackProductEvent: jest.fn() }));
jest.mock("@components/user-tour/spotlight", () => ({
	__esModule: true,
	default: ({ step, onPause, onNext }: any) => (
		<div>
			<p>{step.title}</p>
			<button onClick={onPause}>Pause spotlight</button>
			<button onClick={() => onPause("consent_banner")}>Pause for privacy choices</button>
			<button onClick={onNext}>Pointer next</button>
		</div>
	),
}));
jest.mock("@components/upgradeModal", () => ({
	__esModule: true,
	default: ({ feature, onOpenChange, isOpen }: any) =>
		isOpen ? (
			<div role='dialog' aria-label={`Upgrade ${feature}`}>
				<button onClick={() => onOpenChange(false)}>Cancel upgrade</button>
			</div>
		) : null,
}));
function Harness() {
	const { report } = useUserTour();
	return (
		<>
			<button onClick={() => report({ type: "overlay.ready", ownerId: "owner", id: "overlay-1" })}>Load existing overlay</button>
			<button onClick={() => report({ type: "overlay.saved", ownerId: "owner", id: "overlay-1", named: true, source: true })}>Save successfully</button>
		</>
	);
}
const mount = (initialProgress = defaultProgress(), accountId = "owner") =>
	render(
		<UserTourProvider accountId={accountId} initialProgress={initialProgress}>
			<Harness />
		</UserTourProvider>,
	);
beforeEach(() => {
	const sidebar = document.createElement("div");
	sidebar.id = "dashboard-utilities";
	sidebar.setAttribute("data-dashboard-utilities-ready", "true");
	document.body.append(sidebar);
	jest.clearAllMocks();
	currentPath = "/dashboard";
	localStorage.clear();
	save.mockImplementation(async (accountId: string) => ({ ok: true, accountId }));
});
afterEach(() => document.getElementById("dashboard-utilities")?.remove());
it("opens a first-use checklist with a ring and five concise sections", () => {
	mount();
	expect(screen.getByRole("region", { name: "Your Clipify guide" })).toBeVisible();
	expect(screen.getByRole("progressbar", { name: "Get your first overlay running progress" })).toHaveAttribute("aria-valuenow", "0");
	expect(screen.getByText("Explore Clipify")).toBeVisible();
	expect(screen.queryByText(/Progress is saved|Need a hand|click to replay|click to continue/)).not.toBeInTheDocument();
});
it("uses the server snapshot after browser storage is cleared", () => {
	const state: GuideProgress = { ...defaultProgress(), completed: ["overlay.name", "overlay.source"], minimized: true };
	const view = mount(state);
	view.unmount();
	localStorage.clear();
	mount(state);
	expect(screen.getByRole("button", { name: /Get started.*50%/ })).toBeVisible();
	expect(screen.queryByRole("region", { name: "Your Clipify guide" })).not.toBeInTheDocument();
});
it("starts replay at the navigation control without calling router.push", async () => {
	currentPath = "/dashboard/overlay/overlay-1";
	mount({ ...defaultProgress(), overlayId: "overlay-1", completed: ["overlay.name"] });
	fireEvent.click(screen.getByRole("button", { name: /Get started/ }));
	fireEvent.click(screen.getByRole("button", { name: "Create and name your overlay" }));
	expect(await screen.findByText("Open your Dashboard")).toBeVisible();
	expect(push).not.toHaveBeenCalled();
});
it("persists successful owned events through an ordered account-scoped action queue", async () => {
	mount();
	fireEvent.click(screen.getByText("Load existing overlay"));
	fireEvent.click(screen.getByText("Save successfully"));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", expect.objectContaining({ type: "overlay.saved" })));
	expect(save.mock.calls[0][1].type).toBe("overlay.ready");
	expect(save.mock.calls[1][1].type).toBe("overlay.saved");
});
it("opens a popover for skipping and does not skip on cancel or a second request", async () => {
	mount();
	const checkbox = screen.getByRole("checkbox", { name: "Mark Choose your clips as done" });
	fireEvent.click(checkbox);
	expect(screen.getByRole("dialog", { name: "Skip Choose your clips?" })).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
	expect(checkbox).not.toBeChecked();
	fireEvent.click(checkbox);
	expect(checkbox).not.toBeChecked();
	fireEvent.click(screen.getByRole("button", { name: "Skip task" }));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "task.skip", task: "overlay.source" }));
	expect(checkbox).toBeChecked();
	fireEvent.click(checkbox);
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "task.restore", task: "overlay.source" }));
});
it("represents a paused task with an indeterminate checkbox instead of status chips", async () => {
	mount({ ...defaultProgress(), overlayId: "overlay-1", active: { task: "overlay.source", index: 1, paused: true, navigation: [] } });
	expect(screen.getByRole("checkbox", { name: "Mark Choose your clips as done" })).toBePartiallyChecked();
	expect(screen.queryByText(/In progress|Choose another/)).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "Choose your clips" }));
	expect(push).not.toHaveBeenCalled();
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "resume", location: "dashboard", pickerOpen: false }));
});
it("continues from a saved name into clip selection without a completion card", async () => {
	currentPath = "/dashboard/overlay/overlay-1";
	mount({ ...defaultProgress(), overlayId: "overlay-1", active: { task: "overlay.name", index: 2, paused: false, navigation: [] } });
	fireEvent.click(screen.getByText("Save successfully"));
	expect(await screen.findByText("Choose your clips")).toBeVisible();
	expect(screen.queryByText(/done\.|Continue:/)).not.toBeInTheDocument();
});
it("keeps save failures visible and allows retry without losing queued events", async () => {
	save.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
	mount();
	fireEvent.click(screen.getByText("Save successfully"));
	expect(await screen.findByText("Could not save progress.", undefined, { timeout: 3000 })).toBeVisible();
	expect(track).toHaveBeenCalledWith("setup_failed", { reason: "progress_save_failed", cause: "network" });
	fireEvent.click(screen.getByRole("button", { name: "Retry" }));
	await waitFor(() => expect(screen.queryByText("Could not save progress.")).not.toBeInTheDocument());
	expect(save).toHaveBeenCalledTimes(3);
});
it("retries an interrupted save once before reporting a failure", async () => {
	save.mockRejectedValueOnce(new Error("navigation interrupted"));
	mount();
	fireEvent.click(screen.getByText("Save successfully"));
	await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 3000 });
	await waitFor(() => expect(document.querySelector("[data-guide-sync]")).toHaveAttribute("data-guide-sync", "idle"));
	expect(screen.queryByText("Could not save progress.")).not.toBeInTheDocument();
	expect(track).not.toHaveBeenCalledWith("setup_failed", expect.anything());
});
it("reports a rejected save without retrying it", async () => {
	save.mockResolvedValueOnce({ ok: false });
	mount();
	fireEvent.click(screen.getByText("Save successfully"));
	expect(await screen.findByText("Could not save progress.")).toBeVisible();
	expect(save).toHaveBeenCalledTimes(1);
	expect(track).toHaveBeenCalledWith("setup_failed", { reason: "progress_save_failed", cause: "rejected" });
});
it("keeps another account's snapshot isolated", () => {
	const view = mount({ ...defaultProgress(), completed: ["overlay.name"], minimized: true });
	view.unmount();
	mount(defaultProgress(), "other");
	expect(screen.getByRole("button", { name: /Get started.*0%/ })).toBeVisible();
});
it("honors unavailable Theme Studio without navigating or forcing an upgrade", () => {
	render(
		<UserTourProvider accountId='owner' appearanceAvailable={false}>
			<Harness />
		</UserTourProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Choose colors and style" }));
	expect(screen.getByText("Theme Studio requires Pro.")).toHaveAttribute("role", "status");
	expect(push).not.toHaveBeenCalled();
});
it("offers the contextual Pro dialog only on request and keeps guide progress after cancellation", async () => {
	const snapshot = { ...defaultProgress(), welcomeSeen: true, completed: ["overlay.name" as const] };
	render(
		<UserTourProvider accountId='owner' initialProgress={snapshot} appearanceAvailable={false} upgradeUser={{ id: "owner", plan: "free" } as never}>
			<Harness />
		</UserTourProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Choose colors and style" }));
	expect(screen.getByText(/Match your stream with custom colors/)).toBeVisible();
	expect(screen.queryByRole("dialog", { name: "Upgrade theme_studio" })).not.toBeInTheDocument();
	await act(async () => fireEvent.click(screen.getByRole("button", { name: "Explore Theme Studio with Pro" })));
	expect(await screen.findByRole("dialog", { name: "Upgrade theme_studio" })).toBeVisible();
	await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel upgrade" })));
	expect(screen.queryByRole("dialog", { name: "Upgrade theme_studio" })).not.toBeInTheDocument();
	expect(screen.getByRole("checkbox", { name: "Mark Create and name your overlay as done" })).toBeChecked();
	expect(save).not.toHaveBeenCalled();
	expect(push).not.toHaveBeenCalled();
});
it("pauses an existing spotlight before explaining a locked appearance task", async () => {
	render(
		<UserTourProvider accountId='owner' appearanceAvailable={false} initialProgress={{ ...defaultProgress(), welcomeSeen: true, active: { task: "overlay.source", index: 0, paused: false, navigation: [] } }}>
			<Harness />
		</UserTourProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Choose colors and style" }));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "pause" }));
	expect(screen.queryByRole("button", { name: "Pause spotlight" })).not.toBeInTheDocument();
	expect(screen.getByText("Theme Studio requires Pro.")).toBeVisible();
});
it("yields to consent preferences and leaves the pointer paused", async () => {
	mount();
	fireEvent.click(screen.getByRole("button", { name: "Create and name your overlay" }));
	await screen.findByText("Open Overlays");
	fireEvent(window, new CustomEvent("clipify:consent-preferences-visibility", { detail: { visible: true } }));
	expect(screen.queryByRole("complementary", { name: "Clipify guide" })).not.toBeInTheDocument();
	fireEvent(window, new CustomEvent("clipify:consent-preferences-visibility", { detail: { visible: false } }));
	expect(screen.getByRole("checkbox", { name: "Mark Create and name your overlay as done" })).toBePartiallyChecked();
});
it("emits only safe task identifiers for successful actions", async () => {
	mount();
	fireEvent.click(screen.getByText("Save successfully"));
	await waitFor(() => expect(track).toHaveBeenCalledWith("guide_task_completed", { journey: "overlay", task: "overlay.name" }));
	expect(JSON.stringify(track.mock.calls)).not.toContain("overlay-1");
});
it("recognizes a nonempty preview after asynchronous loading", async () => {
	function Preview() {
		const { report } = useUserTour();
		const [count, setCount] = React.useState(0);
		return (
			<>
				<button
					onClick={() => {
						report({ type: "overlay.ready", ownerId: "owner", id: "overlay-1" });
						setCount(2);
					}}
				>
					Load clips
				</button>
				<PreviewTourCheckpoint ownerId='owner' overlayId='overlay-1' count={count} isOpen />
			</>
		);
	}
	render(
		<UserTourProvider accountId='owner'>
			<Preview />
		</UserTourProvider>,
	);
	fireEvent.click(screen.getByText("Load clips"));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", expect.objectContaining({ type: "overlay.previewed", count: 2 })));
});

it("does not restore launcher focus over a newly opened skip popover", () => {
	jest.useFakeTimers();
	currentPath = "/dashboard/overlay/overlay-1";
	mount({ ...defaultProgress(), overlayId: "overlay-1", minimized: false, active: { task: "overlay.source", index: 0, paused: false, navigation: [] } });
	const launcher = screen.getByRole("button", { name: /Get started/ });
	const focus = jest.spyOn(launcher, "focus");
	fireEvent.click(screen.getByText("Pause spotlight"));
	fireEvent.click(screen.getByRole("checkbox", { name: "Mark Choose your clips as done" }));
	act(() => jest.runOnlyPendingTimers());
	expect(focus).not.toHaveBeenCalled();
	focus.mockRestore();
	jest.useRealTimers();
});
it("records why the guide paused and explains a pause for privacy choices", () => {
	currentPath = "/dashboard/overlays";
	mount({ ...defaultProgress(), minimized: false, active: { task: "overlay.name", index: 0, paused: false, navigation: [] } });
	fireEvent.click(screen.getByText("Pause for privacy choices"));
	expect(track).toHaveBeenCalledWith("guide_paused", { journey: "overlay", task: "overlay.name", reason: "consent_banner" });
	expect(screen.getByText("Choose your privacy settings first, then click the task to continue.")).toBeVisible();
});
it("records a pause from the guide's own close control", () => {
	currentPath = "/dashboard/overlays";
	mount({ ...defaultProgress(), minimized: false, active: { task: "overlay.name", index: 0, paused: false, navigation: [] } });
	fireEvent.click(screen.getByText("Pause spotlight"));
	expect(track).toHaveBeenCalledWith("guide_paused", { journey: "overlay", task: "overlay.name", reason: "closed" });
});
it("shows the last section's own count after reload instead of Guides or core progress", () => {
	mount({ ...defaultProgress(), journeyId: "appearance", completed: ["overlay.name", "overlay.source", "overlay.preview", "overlay.setup", "appearance.clip-filters", "appearance.style", "appearance.components", "appearance.preview"], minimized: true });
	const launcher = screen.getByRole("button", { name: "Make your overlay yours · 100%" });
	expect(launcher).toHaveTextContent("100%");
	expect(screen.queryByText("Guides")).not.toBeInTheDocument();
	expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
});

it("retains completed task credit while the next task is in progress", () => {
	mount({ ...defaultProgress(), overlayId: "overlay-1", completed: ["overlay.name"], active: { task: "overlay.source", index: 0, paused: true } });
	expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "38");
	expect(screen.getByRole("button", { name: "Get started · 38%" })).toHaveTextContent("38%");
});

it("keeps the ring percentage format when a task finishes", () => {
	const view = mount({ ...defaultProgress(), completed: ["overlay.name"], minimized: true });
	expect(screen.getByRole("button", { name: "Get started · 25%" })).toHaveTextContent("25%");
	view.unmount();
	mount({ ...defaultProgress(), completed: ["overlay.name", "overlay.source"], minimized: true });
	expect(screen.getByRole("button", { name: "Get started · 50%" })).toHaveTextContent("50%");
});

it("starts the first unfinished task from the welcome dialog without routing the user", async () => {
	mount();
	fireEvent.click(screen.getByRole("button", { name: "Start guided tour" }));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "welcome.start", location: "dashboard" }));
	expect(screen.queryByRole("dialog", { name: "Welcome" })).not.toBeInTheDocument();
	expect(push).not.toHaveBeenCalled();
	expect(track).toHaveBeenCalledWith("guide_started", { journey: "overlay", task: "overlay.name", source: "welcome" });
});
it.each(["/dashboard/runners/runner-1", "/dashboard/settings", "/dashboard/overlay/overlay-1"])("defers the welcome on %s until the user opens the Dashboard", (path) => {
	currentPath = path;
	const view = mount();
	expect(screen.queryByRole("dialog", { name: "Welcome" })).not.toBeInTheDocument();
	expect(save).not.toHaveBeenCalledWith("owner", { type: "welcome.dismiss" });
	currentPath = "/dashboard";
	view.rerender(
		<UserTourProvider accountId='owner'>
			<Harness />
		</UserTourProvider>,
	);
	expect(screen.getByRole("dialog", { name: "Welcome" })).toBeVisible();
});
it("remembers Maybe later and does not offer the welcome to returning accounts", async () => {
	const view = mount();
	fireEvent.click(screen.getByRole("button", { name: "Maybe later" }));
	await waitFor(() => expect(save).toHaveBeenCalledWith("owner", { type: "welcome.dismiss" }));
	expect(screen.queryByRole("dialog", { name: "Welcome" })).not.toBeInTheDocument();
	view.unmount();
	mount({ ...defaultProgress(), welcomeSeen: true });
	expect(screen.queryByRole("dialog", { name: "Welcome" })).not.toBeInTheDocument();
});

it("keeps badge counters out of the checklist while preserving skipped task status", () => {
	mount({ ...defaultProgress(), welcomeSeen: true, completed: ["overlay.name"], skipped: ["overlay.source"] });
	expect(screen.queryByLabelText("Clipify Expert progress")).not.toBeInTheDocument();
	expect(screen.getByText("Skipped")).toBeVisible();
	expect(screen.getByRole("button", { name: "Choose your clips" })).toHaveTextContent("Skipped");
});

it("opens the next chapter when the current chapter finishes without starting it", async () => {
	mount({ ...defaultProgress(), welcomeSeen: true, minimized: true, overlayId: "overlay-1", copiedOverlayId: "overlay-1", completed: ["overlay.name", "overlay.source", "overlay.preview"], active: { task: "overlay.setup", index: 1, paused: false } });
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Pointer next" }));
	});
	expect(screen.getByRole("region", { name: "Your Clipify guide" })).toBeVisible();
	expect(screen.getByRole("button", { name: "Make your overlay yours · 0%" })).toBeVisible();
	expect(screen.queryByRole("button", { name: "Pointer next" })).not.toBeInTheDocument();
	expect(save).toHaveBeenCalledWith("owner", { type: "next" });
});

it("keeps the expanded checklist outside the sidebar clipping container", async () => {
	const sidebar = document.getElementById("dashboard-utilities")!;
	try {
		const view = mount();
		await waitFor(() => expect(sidebar).toContainElement(screen.getByRole("button", { name: /Get started.*0%/ })));
		expect(sidebar).not.toContainElement(screen.getByRole("region", { name: "Your Clipify guide" }));
		fireEvent.click(screen.getByRole("button", { name: "Minimize guide" }));
		expect(screen.queryByRole("region", { name: "Your Clipify guide" })).not.toBeInTheDocument();
		view.unmount();
	} finally {
		sidebar.remove();
	}
});

it("keeps Explore Clipify available before the first privacy choice", async () => {
	const banner = document.createElement("h2");
	banner.id = "consent-banner-title";
	document.body.append(banner);
	try {
		render(
			<UserTourProvider accountId='owner' initialProgress={{ ...defaultProgress(), minimized: false }}>
				<Harness />
			</UserTourProvider>,
		);
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 40));
		});
		expect(screen.getByRole("button", { name: /Get started/ })).toBeVisible();
		expect(screen.queryByRole("region", { name: "Your Clipify guide" })).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /Get started/ }));
		expect(screen.getByRole("region", { name: "Your Clipify guide" })).toBeVisible();
	} finally {
		banner.remove();
	}
});

it("returns keyboard focus to navigation when the guide launcher is hidden", () => {
	jest.useFakeTimers();
	const toggle = document.createElement("button");
	toggle.setAttribute("aria-label", "Toggle navigation");
	document.body.append(toggle);
	const view = mount({ ...defaultProgress(), minimized: true, overlayId: "overlay-1", active: { task: "overlay.source", index: 0, paused: false, navigation: [] } });
	try {
		document.getElementById("dashboard-utilities")!.hidden = true;
		fireEvent.click(screen.getByText("Pause spotlight"));
		act(() => jest.runOnlyPendingTimers());
		expect(toggle).toHaveFocus();
	} finally {
		view.unmount();
		toggle.remove();
		jest.useRealTimers();
	}
});

it("returns focus to the visible guide launcher on desktop", () => {
	jest.useFakeTimers();
	const view = mount({ ...defaultProgress(), minimized: true, overlayId: "overlay-1", active: { task: "overlay.source", index: 0, paused: false, navigation: [] } });
	const launcher = screen.getByRole("button", { name: /Get started/ });
	const rectangles = jest.spyOn(launcher, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
	try {
		fireEvent.click(screen.getByText("Pause spotlight"));
		act(() => jest.runOnlyPendingTimers());
		expect(launcher).toHaveFocus();
	} finally {
		rectangles.mockRestore();
		view.unmount();
		jest.useRealTimers();
	}
});

it.each([true, false])("exposes the Home setup action only with overlay editing permission: %s", (setupAvailable) => {
	function Setup() {
		const { nextSetupTask } = useUserTour();
		return <span>{nextSetupTask ? "Setup available" : "Setup hidden"}</span>;
	}
	render(
		<UserTourProvider accountId='owner' setupAvailable={setupAvailable}>
			<Setup />
		</UserTourProvider>,
	);
	expect(screen.getByText(setupAvailable ? "Setup available" : "Setup hidden")).toBeVisible();
});
it("keeps the open panel in place while its launcher moves between sidebar hosts", async () => {
	const sidebar = document.getElementById("dashboard-utilities")!;
	sidebar.removeAttribute("data-dashboard-utilities-ready");
	mount();
	const panel = screen.getByRole("region", { name: "Your Clipify guide" });
	await act(async () => sidebar.setAttribute("data-dashboard-utilities-ready", "true"));
	await waitFor(() => expect(sidebar).toContainElement(screen.getByRole("button", { name: /Get started.*0%/ })));
	expect(screen.getByRole("region", { name: "Your Clipify guide" })).toBe(panel);
});
