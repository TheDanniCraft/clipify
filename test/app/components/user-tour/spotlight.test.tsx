import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Spotlight from "@components/user-tour/spotlight";
const highlight = jest.fn();
const destroy = jest.fn();
const refresh = jest.fn();
let config: any;
jest.mock("driver.js", () => ({
	driver: (value: unknown) => {
		config = value;
		return { highlight, destroy, refresh };
	},
}));
beforeEach(() => {
	jest.clearAllMocks();
	window.matchMedia = jest.fn().mockReturnValue({ matches: true });
});
const step = { target: "control", title: "Choose clips", description: "Choose a source", next: true };
it("highlights the real control with interaction enabled and reduced motion respected", () => {
	const pause = jest.fn();
	const next = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Real control</button>
			<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	expect(config).toMatchObject({ disableActiveInteraction: false, animate: false });
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: document.querySelector('[data-tour="control"]'), popover: expect.objectContaining({ onNextClick: next }) }));
	act(() => config.onDestroyed());
	expect(pause).toHaveBeenCalledTimes(1);
	view.unmount();
	expect(destroy).toHaveBeenCalled();
});
it("waits for delayed targets and pauses if none appears", () => {
	jest.useFakeTimers();
	const missing = jest.fn();
	const view = render(<Spotlight step={step} onPause={jest.fn()} onMissing={missing} onNext={jest.fn()} />);
	expect(highlight).not.toHaveBeenCalled();
	act(() => jest.advanceTimersByTime(8000));
	expect(missing).toHaveBeenCalledTimes(1);
	view.unmount();
	jest.useRealTimers();
});
it("action steps have no Continue escape hatch and setup confirmation is explicit", () => {
	const confirm = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Copy</button>
			<Spotlight step={{ ...step, next: false }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} onConfirm={confirm} />
		</>,
	);
	expect(highlight.mock.calls[0][0].popover.onNextClick).toBe(confirm);
	view.unmount();
	highlight.mockClear();
	render(
		<>
			<button data-tour='control'>Save</button>
			<Spotlight step={{ ...step, next: false }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(highlight.mock.calls[0][0].popover.showButtons).toEqual([]);
});

it("pauses on Escape independently of native popover dismissal", () => {
	const pause = jest.fn();
	render(
		<>
			<button data-tour='control'>Real control</button>
			<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
	expect(pause).toHaveBeenCalledTimes(1);
});

it("finds a target whose anchor appears after asynchronous access loading", async () => {
	const pause = jest.fn(),
		missing = jest.fn(),
		next = jest.fn();
	const view = render(
		<>
			<button>Delayed control</button>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	expect(highlight).not.toHaveBeenCalled();
	view.rerender(
		<>
			<button data-tour='control'>Delayed control</button>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(highlight).toHaveBeenCalled();
});

it("suspends for an application dialog even when aria-modal is omitted", async () => {
	const pause = jest.fn(),
		missing = jest.fn(),
		next = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Open clips</button>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	view.rerender(
		<>
			<button data-tour='control'>Open clips</button>
			<div role='dialog' data-slot='modal-dialog'>
				Choose clips
			</div>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(pause).not.toHaveBeenCalled();
	expect(destroy).toHaveBeenCalled();
	view.rerender(
		<>
			<button data-tour='control'>Open clips</button>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(highlight).toHaveBeenCalledTimes(2);
	expect(next).not.toHaveBeenCalled();
});

it("keeps a portalled select open without pausing the guide", async () => {
	const pause = jest.fn(),
		missing = jest.fn(),
		next = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Choose source</button>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	view.rerender(
		<>
			<button data-tour='control'>Choose source</button>
			<div role='dialog' data-slot='select-popover'>
				<div role='listbox'>Options</div>
			</div>
			<Spotlight step={step} onPause={pause} onMissing={missing} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(pause).not.toHaveBeenCalled();
});
it("keeps an access-locked filter region read-only during a spotlight", () => {
	render(
		<>
			<div data-tour='control' data-tour-readonly='true'>
				Locked filters
			</div>
			<Spotlight step={step} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ disableActiveInteraction: true }));
});
it("hands focus to an expected clip dialog and resumes the same pointer after it closes", async () => {
	const pause = jest.fn();
	const pointer = <Spotlight step={{ ...step, allowDialog: true }} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />;
	const view = render(
		<>
			<button data-tour='control'>Add clips</button>
			{pointer}
		</>,
	);
	view.rerender(
		<>
			<button data-tour='control'>Add clips</button>
			<div data-slot='modal-dialog' role='dialog'>
				Choose clips
			</div>
			{pointer}
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(destroy).toHaveBeenCalled();
	expect(pause).not.toHaveBeenCalled();
	view.rerender(
		<>
			<button data-tour='control'>Add clips</button>
			{pointer}
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(highlight).toHaveBeenCalledTimes(2);
});
it("advances a tab step only when the real tab becomes selected", async () => {
	const next = jest.fn();
	const view = render(
		<>
			<button role='tab' aria-selected='false' data-tour='control'>
				Playlists
			</button>
			<Spotlight step={{ ...step, action: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	expect(next).not.toHaveBeenCalled();
	view.rerender(
		<>
			<button role='tab' aria-selected='true' data-tour='control'>
				Playlists
			</button>
			<Spotlight step={{ ...step, action: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
});
it("preserves the application's expanded state when Driver annotates a control", () => {
	highlight.mockImplementationOnce(({ element }) => {
		element.setAttribute("aria-expanded", "true");
		element.setAttribute("aria-haspopup", "dialog");
	});
	render(
		<>
			<button data-tour='control' aria-expanded='false' aria-haspopup='menu'>
				Open menu
			</button>
			<Spotlight step={step} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(document.querySelector('[data-tour="control"]')).toHaveAttribute("aria-expanded", "false");
	expect(document.querySelector('[data-tour="control"]')).toHaveAttribute("aria-haspopup", "menu");
});
it("advances after a real menu reveals its next control", async () => {
	const next = jest.fn();
	const pointer = <Spotlight step={{ ...step, action: true, reveals: "menu-tools" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />;
	const view = render(
		<>
			<button data-tour='control'>Open menu</button>
			{pointer}
		</>,
	);
	expect(next).not.toHaveBeenCalled();
	view.rerender(
		<>
			<button data-tour='control'>Open menu</button>
			<div role='menuitem' data-tour='menu-tools'>
				Tools
			</div>
			{pointer}
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
});
it("lets support controls open their normal UI by pausing on the user's click", () => {
	const pause = jest.fn();
	render(
		<>
			<button data-tour='control'>Report a problem</button>
			<Spotlight step={{ ...step, pauseOnInteract: true }} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	act(() => document.querySelector('[data-tour="control"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })));
	expect(pause).toHaveBeenCalledTimes(1);
});
it("renders the guide actions through HeroUI instead of Driver buttons", () => {
	const previous = jest.fn(),
		next = jest.fn(),
		pause = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Save</button>
			<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={next} onPrevious={previous} />
		</>,
	);
	const wrapper = document.createElement("div"),
		closeButton = document.createElement("button");
	closeButton.style.display = "none";
	wrapper.appendChild(closeButton);
	document.body.appendChild(wrapper);
	const popover = highlight.mock.calls[0][0].popover;
	expect(popover.showButtons).toEqual([]);
	act(() => popover.onPopoverRender({ wrapper, closeButton }));
	expect(screen.getByRole("button", { name: "Back" })).not.toHaveClass("driver-popover-prev-btn");
	fireEvent.click(screen.getByRole("button", { name: "Back" }));
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	fireEvent.click(screen.getByRole("button", { name: "Pause guide" }));
	expect(previous).toHaveBeenCalledTimes(1);
	expect(next).toHaveBeenCalledTimes(1);
	expect(pause).toHaveBeenCalledTimes(1);
	view.unmount();
	wrapper.remove();
});

it("refreshes portal geometry after Driver finishes its highlight animation", () => {
	render(
		<>
			<button data-tour='control'>Save</button>
			<Spotlight step={step} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	act(() => config.onHighlighted());
	expect(refresh).toHaveBeenCalledTimes(1);
});
it("keeps guided picker controls inside the owning modal focus scope after Driver repositions them", async () => {
	const pause = jest.fn(),
		next = jest.fn();
	const view = render(
		<>
			<div role='dialog' data-slot='modal-dialog'>
				<input data-tour='control' />
			</div>
			<Spotlight step={{ ...step, inDialog: true }} onPause={pause} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	const modal = screen.getByRole("dialog");
	expect(pause).not.toHaveBeenCalled();
	expect(modal).toHaveAttribute("data-tour-guided-dialog", "true");
	const wrapper = document.createElement("div"),
		closeButton = document.createElement("button");
	closeButton.style.display = "none";
	wrapper.appendChild(closeButton);
	wrapper.setAttribute("inert", "");
	wrapper.setAttribute("aria-hidden", "true");
	document.body.appendChild(wrapper);
	act(() => highlight.mock.calls[0][0].popover.onPopoverRender({ wrapper, closeButton }));
	expect(modal).toContainElement(wrapper);
	expect(wrapper).not.toHaveAttribute("inert");
	expect(wrapper).not.toHaveAttribute("aria-hidden");
	await act(async () => {});
	refresh.mockClear();
	await act(async () => {
		document.body.appendChild(wrapper);
		wrapper.setAttribute("inert", "");
		wrapper.setAttribute("aria-hidden", "true");
		config.onPopoverPositioned();
	});
	expect(modal).toContainElement(wrapper);
	expect(wrapper).not.toHaveAttribute("inert");
	expect(wrapper).not.toHaveAttribute("aria-hidden");
	// Positioning must settle rather than repeatedly moving the panel between body and modal.
	const refreshes = refresh.mock.calls.length;
	await act(async () => {});
	expect(refresh).toHaveBeenCalledTimes(refreshes);
	const windowTab = jest.fn();
	window.addEventListener("keydown", windowTab);
	const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
	act(() => modal.querySelector("input")!.dispatchEvent(tab));
	expect(tab.defaultPrevented).toBe(false);
	expect(windowTab).not.toHaveBeenCalled();
	window.removeEventListener("keydown", windowTab);
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
	expect(next).toHaveBeenCalledTimes(1);
	view.unmount();
	expect(modal).not.toHaveAttribute("data-tour-guided-dialog");
});

it("advances into the expected clip dialog when its guided search appears", async () => {
	const next = jest.fn();
	const pause = jest.fn();
	const pointer = <Spotlight step={{ ...step, action: true, allowDialog: true, reveals: "clip-search" }} onPause={pause} onMissing={jest.fn()} onNext={next} />;
	const view = render(
		<>
			<button data-tour='control'>Add clips</button>
			{pointer}
		</>,
	);
	view.rerender(
		<>
			<button data-tour='control'>Add clips</button>
			<div data-slot='modal-dialog' role='dialog'>
				<input data-tour='clip-search' />
			</div>
			{pointer}
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
	expect(pause).not.toHaveBeenCalled();
});
it("holds a reveal checkpoint while an unrelated navigation dialog owns focus", async () => {
	const next = jest.fn();
	const pause = jest.fn();
	const pointer = <Spotlight step={{ ...step, action: true, allowDialog: true, reveals: "clip-search" }} onPause={pause} onMissing={jest.fn()} onNext={next} />;
	const view = render(
		<>
			<button data-tour='control'>Add clips</button>
			<input data-tour='clip-search' />
			<div data-slot='modal-dialog' role='dialog'>
				Unsaved changes
			</div>
			{pointer}
		</>,
	);
	expect(next).not.toHaveBeenCalled();
	view.rerender(
		<>
			<button data-tour='control'>Add clips</button>
			<input data-tour='clip-search' />
			{pointer}
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
	expect(pause).not.toHaveBeenCalled();
});
it("advances a navigation step only after its current page is acknowledged", async () => {
	const next = jest.fn();
	const view = render(
		<>
			<span data-tour='control'>Playlists</span>
			<Spotlight step={{ ...step, action: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	expect(next).not.toHaveBeenCalled();
	view.rerender(
		<>
			<span data-tour='control' aria-current='page'>
				Playlists
			</span>
			<Spotlight step={{ ...step, action: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
});
it("advances a normal navigation action once and ignores later clicks", () => {
	const next = jest.fn();
	render(
		<>
			<div data-tour='control'>
				<span>Navigate</span>
			</div>
			<Spotlight step={{ ...step, action: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	fireEvent.click(screen.getByText("Navigate"));
	fireEvent.click(screen.getByText("Navigate"));
	expect(next).toHaveBeenCalledTimes(1);
});
it("waits for destination navigation before declaring its removed target missing", async () => {
	jest.useFakeTimers();
	try {
		const missing = jest.fn();
		const pointer = <Spotlight key='pointer' step={{ ...step, destination: "overlay" }} onPause={jest.fn()} onMissing={missing} onNext={jest.fn()} />;
		const view = render(
			<>
				<button data-tour='control'>Navigate</button>
				{pointer}
			</>,
		);
		view.rerender(<>{pointer}</>);
		await act(async () => {
			await Promise.resolve();
		});
		expect(missing).not.toHaveBeenCalled();
		act(() => jest.advanceTimersByTime(8000));
		expect(missing).toHaveBeenCalledTimes(1);
	} finally {
		jest.useRealTimers();
	}
});
it("acknowledges a closed guided dialog when its control disappears", async () => {
	const next = jest.fn();
	const pointer = <Spotlight key='pointer' step={{ ...step, dialogClosed: true }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />;
	const view = render(
		<>
			<button data-tour='control'>Return</button>
			{pointer}
		</>,
	);
	view.rerender(<>{pointer}</>);
	await act(async () => {
		await Promise.resolve();
	});
	expect(next).toHaveBeenCalledTimes(1);
});
it("refreshes guided modal geometry on scroll and leaves modal Tab handling local", () => {
	const pause = jest.fn(),
		windowKey = jest.fn();
	window.addEventListener("keydown", windowKey);
	try {
		render(
			<>
				<section role='dialog' aria-modal='true'>
					<button data-tour='control'>Picker</button>
				</section>
				<Spotlight step={{ ...step, inDialog: true }} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
			</>,
		);
		fireEvent.scroll(document);
		expect(refresh).toHaveBeenCalled();
		fireEvent.keyDown(screen.getByRole("button", { name: "Picker" }), { key: "Tab" });
		expect(windowKey).not.toHaveBeenCalled();
		fireEvent.keyDown(document, { key: "Escape" });
		expect(pause).not.toHaveBeenCalled();
	} finally {
		window.removeEventListener("keydown", windowKey);
	}
});
it("leaves native popover Escape and Tab handling with its own controls", () => {
	const pause = jest.fn(),
		windowKey = jest.fn();
	window.addEventListener("keydown", windowKey);
	try {
		render(
			<>
				<button data-tour='control'>Select</button>
				<div data-slot='select-popover'>
					<input aria-label='Native search' />
				</div>
				<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
			</>,
		);
		const input = screen.getByRole("textbox", { name: "Native search" });
		fireEvent.keyDown(input, { key: "Tab" });
		expect(windowKey).not.toHaveBeenCalled();
		fireEvent.keyDown(input, { key: "Escape" });
		expect(pause).not.toHaveBeenCalled();
	} finally {
		window.removeEventListener("keydown", windowKey);
	}
});
it("finds the support report control inside its existing shadow root", () => {
	const host = document.createElement("div");
	host.id = "sentry-feedback";
	const root = host.attachShadow({ mode: "open" });
	const actor = document.createElement("button");
	actor.className = "widget__actor";
	root.append(actor);
	document.body.append(host);
	const view = render(<Spotlight step={{ ...step, target: "support-report" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />);
	expect(highlight.mock.calls[0][0].element).toBe(actor);
	view.unmount();
	host.remove();
});
it("finds the existing support chat control and respects normal animation settings", () => {
	window.matchMedia = jest.fn().mockReturnValue({ matches: false });
	render(
		<>
			<button aria-label='Enable support chat'>Chat</button>
			<Spotlight step={{ ...step, target: "support-chat" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(highlight.mock.calls[0][0].element).toBe(screen.getByRole("button", { name: "Enable support chat" }));
	expect(config.animate).toBe(true);
});

it("pauses while the existing consent banner owns the page", () => {
	const pause = jest.fn();
	render(
		<>
			<h2 id='consent-banner-title'>Privacy choices</h2>
			<button data-tour='control'>Continue</button>
			<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(pause).toHaveBeenCalledWith("consent_banner");
	expect(highlight).not.toHaveBeenCalled();
});
it("reports an unexpectedly removed ordinary control without waiting for destination navigation", async () => {
	const missing = jest.fn();
	const pointer = <Spotlight key='pointer' step={step} onPause={jest.fn()} onMissing={missing} onNext={jest.fn()} />;
	const view = render(
		<>
			<button data-tour='control'>Control</button>
			{pointer}
		</>,
	);
	view.rerender(<>{pointer}</>);
	await act(async () => {
		await Promise.resolve();
	});
	expect(missing).toHaveBeenCalledTimes(1);
});
it("leaves non-Escape keys alone and does not pause twice after driver disposal", () => {
	const pause = jest.fn();
	const view = render(
		<>
			<button data-tour='control'>Control</button>
			<Spotlight step={step} onPause={pause} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	fireEvent.keyDown(document, { key: "Enter" });
	expect(pause).not.toHaveBeenCalled();
	const destroyed = config.onDestroyed;
	act(() => destroyed());
	expect(pause).toHaveBeenCalledTimes(1);
	expect(pause).toHaveBeenCalledWith("closed");
	view.unmount();
	act(() => destroyed());
	expect(pause).toHaveBeenCalledTimes(1);
});
it("waits for an unavailable support shadow host without inventing a target", () => {
	jest.useFakeTimers();
	try {
		const missing = jest.fn();
		render(<Spotlight step={{ ...step, target: "support-report" }} onPause={jest.fn()} onMissing={missing} onNext={jest.fn()} />);
		expect(highlight).not.toHaveBeenCalled();
		act(() => jest.advanceTimersByTime(8000));
		expect(missing).toHaveBeenCalledTimes(1);
	} finally {
		jest.useRealTimers();
	}
});
it("highlights a Settings sidebar destination inside the mobile drawer", () => {
	render(
		<section role='dialog' aria-modal='true'>
			<div data-slot='sidebar-mobile'>
				<button data-tour='settings-connections-tab'>Connections</button>
			</div>
			<Spotlight step={{ ...step, target: "settings-connections-tab" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</section>,
	);
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: document.querySelector('[data-tour="settings-connections-tab"]') }));
});

it("prefers actual sidebar destinations over Home quick links", () => {
	render(
		<>
			<button data-tour='clips-tab'>Quick link</button>
			<button data-guide-navigation data-tour='clips-tab'>
				Sidebar
			</button>
			<Spotlight step={{ ...step, target: "clips-tab" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: screen.getByRole("button", { name: "Sidebar" }) }));
});
it.each(["streams-tab", "clips-tab", "clip-layouts-tab", "overlays-tab"])("owns the mobile drawer while highlighting %s", (target) => {
	render(
		<section role='dialog' aria-modal='true'>
			<div data-slot='sidebar-mobile'>
				<button data-guide-navigation data-tour={target}>
					Destination
				</button>
			</div>
			<Spotlight step={{ ...step, target }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</section>,
	);
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: screen.getByRole("button", { name: "Destination" }) }));
});

it("waits for the mobile drawer to finish entering before scrolling and highlighting its target", async () => {
	const scrollIntoView = jest.fn();
	render(
		<section role='dialog' aria-modal='true' data-testid='sheet' data-entering='true'>
			<div data-slot='sidebar-mobile'>
				<button
					data-guide-navigation
					data-tour='clips-tab'
					ref={(node) => {
						if (node) node.scrollIntoView = scrollIntoView;
					}}
				>
					Destination
				</button>
			</div>
			<Spotlight step={{ ...step, target: "clips-tab" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</section>,
	);
	expect(scrollIntoView).not.toHaveBeenCalled();
	expect(highlight).not.toHaveBeenCalled();
	await act(async () => screen.getByTestId("sheet").removeAttribute("data-entering"));
	expect(scrollIntoView).toHaveBeenCalledTimes(1);
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: screen.getByRole("button", { name: "Destination" }) }));
});

it("closes the mobile navigation before highlighting page content outside its focus scope", () => {
	const close = jest.fn();
	render(
		<>
			<button aria-label='Toggle navigation' aria-expanded='true' onClick={close}>
				Menu
			</button>
			<div
				data-slot='sidebar-mobile'
				ref={(node) => {
					if (node) node.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
				}}
			>
				Navigation
			</div>
			<div data-tour='home-overview'>Home content</div>
			<Spotlight step={{ ...step, target: "home-overview" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(close).toHaveBeenCalledTimes(1);
	expect(highlight).not.toHaveBeenCalled();
});

it("waits for the destination page when a sidebar section is current on a detail page", () => {
	const next = jest.fn();
	render(
		<>
			<button data-guide-navigation data-tour='clips-tab' aria-current='page'>
				Clip Inventory
			</button>
			<Spotlight step={{ ...step, target: "clips-tab", action: true, reveals: "clip-inventory" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={next} />
		</>,
	);
	expect(next).not.toHaveBeenCalled();
	expect(highlight).toHaveBeenCalledWith(expect.objectContaining({ element: screen.getByRole("button", { name: "Clip Inventory" }) }));
});

it("advances when a modal step replaces its button with the revealed next screen", async () => {
	const next = jest.fn(),
		missing = jest.fn();
	const props = { step: { ...step, target: "export-next", action: true, reveals: "export-destination", inDialog: true }, onPause: jest.fn(), onMissing: missing, onNext: next };
	const view = render(
		<section role='dialog' aria-modal='true'>
			<button data-tour='export-next'>Next</button>
			<Spotlight {...props} />
		</section>,
	);
	await act(async () =>
		view.rerender(
			<section role='dialog' aria-modal='true'>
				<div data-tour='export-destination'>Destination settings</div>
				<Spotlight {...props} />
			</section>,
		),
	);
	expect(next).toHaveBeenCalledTimes(1);
	expect(missing).not.toHaveBeenCalled();
});

it("expands a closed resource group through its actual disclosure button", () => {
	const expand = jest.fn();
	render(
		<>
			<div
				data-tour='resources-group'
				aria-expanded='false'
				ref={(node) => {
					if (node) node.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
				}}
			>
				<button data-slot='sidebar-menu-trigger' onClick={expand}>
					Expand
				</button>
				<span
					data-guide-navigation
					data-tour='clip-layouts-tab'
					style={{ visibility: "hidden" }}
					ref={(node) => {
						if (node) node.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
					}}
				>
					Retained during collapse
				</span>
			</div>
			<Spotlight step={{ ...step, target: "clip-layouts-tab" }} onPause={jest.fn()} onMissing={jest.fn()} onNext={jest.fn()} />
		</>,
	);
	expect(expand).toHaveBeenCalledTimes(1);
});
