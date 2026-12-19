"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@heroui/react";
import { IconX } from "@tabler/icons-react";
import { driver } from "driver.js";
import { tourModalSelector, tourPopoverSelector, type GuideStep } from "@lib/userTour";

export type GuidePauseReason = "closed" | "escape" | "interaction" | "consent_banner";
export type SpotlightProps = { step: GuideStep; onPause: (reason: GuidePauseReason) => void; onMissing: () => void; onNext: () => void; onPrevious?: () => void; onConfirm?: () => void };
export default function Spotlight({ step, onPause, onMissing, onNext, onPrevious, onConfirm }: SpotlightProps) {
	const [popoverHost, setPopoverHost] = useState<HTMLElement | null>(null);
	const driverRef = useRef<ReturnType<typeof driver> | null>(null);
	useLayoutEffect(() => {
		const wrapper = popoverHost?.parentElement;
		if (!wrapper) return;
		const refresh = () => driverRef.current?.refresh();
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
		observer?.observe(wrapper);
		refresh();
		return () => observer?.disconnect();
	}, [popoverHost]);
	useEffect(() => {
		let disposed = false;
		let shown = false;
		let requestedNavigation = false;
		let requestedResources = false;
		let requestedNavigationClose = false;
		const sidebarStep = step.target.startsWith("settings-") || step.target === "tools-group" || step.target === "nav-tools" || step.target.endsWith("-tab") || step.target === "dashboard-home";
		let suspended = false;
		let advanced = false;
		let missingTimer: ReturnType<typeof setTimeout> | undefined;
		let guidedModal: HTMLElement | null = null;
		let guidedPopover: HTMLElement | null = null;
		const restorePopoverScope = () => {
			// React Aria may inert the newly body-portalled wrapper before it is moved into its modal.
			if ((!step.inDialog && !sidebarStep) || !guidedModal || !guidedPopover) return;
			// Driver refreshes may move the panel back to body; keep React Aria's modal ownership.
			if (!guidedModal.contains(guidedPopover)) guidedModal.appendChild(guidedPopover);
			if (guidedPopover.hasAttribute("inert")) guidedPopover.removeAttribute("inert");
			if (guidedPopover.getAttribute("aria-hidden") === "true") guidedPopover.removeAttribute("aria-hidden");
		};
		const preserveAria = (element: HTMLElement | null, action: () => void) => {
			const values = ["aria-expanded", "aria-haspopup", "aria-controls"].map((name) => [name, element?.getAttribute(name)] as const);
			action();
			if (element)
				for (const [name, value] of values) {
					if (value == null) element.removeAttribute(name);
					else element.setAttribute(name, value);
				}
		};
		const target = () => {
			if (step.target === "support-report") return document.querySelector<HTMLElement>('[data-tour="support-report"]') ?? document.querySelector("#sentry-feedback")?.shadowRoot?.querySelector<HTMLElement>(".widget__actor") ?? null;
			if (step.target === "support-chat") return document.querySelector<HTMLElement>('[aria-label="Enable support chat"], .woot--bubble-holder');
			const navigation = sidebarStep ? [...document.querySelectorAll<HTMLElement>(`[data-guide-navigation][data-tour="${step.target}"]`)] : [];
			const matches = navigation.length ? navigation : [...document.querySelectorAll<HTMLElement>(`[data-tour="${step.target}"]`)];
			return matches.find((element) => element.getClientRects().length > 0) ?? matches[0] ?? null;
		};
		const spotlight = driver({
			animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
			overlayOpacity: 0.55,
			stagePadding: 8,
			stageRadius: 10,
			disableActiveInteraction: false,
			allowPageInteraction: true,
			allowKeyboardControl: false,
			overlayClickBehavior: "none",
			popoverClass: "clipify-tour-popover",
			onPopoverPositioned: restorePopoverScope,
			onHighlighted: () => {
				restorePopoverScope();
				spotlight.refresh();
			},
			onDestroyed: () => {
				if (!disposed && !suspended) onPause("closed");
			},
		});
		driverRef.current = spotlight;
		const currentModal = () => Array.from(document.querySelectorAll<HTMLElement>(`${tourModalSelector}, [data-slot="sidebar-mobile"]`)).findLast((modal) => !modal.closest('[data-exiting="true"]'));
		const ownsModal = (modal: HTMLElement | undefined, element: HTMLElement | null) => Boolean(modal && element && modal.contains(element) && (step.inDialog || element.closest('[data-slot="sidebar-mobile"]')));
		const show = () => {
			if (disposed) return;
			if (document.querySelector("#consent-banner-title")) {
				onPause("consent_banner");
				return;
			}
			const element = target();
			const drawer = document.querySelector<HTMLElement>('[data-slot="sidebar-mobile"]');
			if (!sidebarStep && !step.inDialog && element && drawer?.getClientRects().length && !drawer.contains(element) && !requestedNavigationClose) {
				const toggle = document.querySelector<HTMLButtonElement>('[aria-label="Toggle navigation"][aria-expanded="true"]');
				if (toggle) {
					requestedNavigationClose = true;
					toggle.click();
					return;
				}
			}
			const modal = currentModal();
			if (sidebarStep && !requestedNavigation && !element?.getClientRects().length) {
				const toggle = document.querySelector<HTMLButtonElement>('[aria-label="Toggle navigation"][aria-expanded="false"]');
				if (toggle && !toggle.disabled) {
					requestedNavigation = true;
					toggle.click();
					return;
				}
			}
			if (sidebarStep && !requestedResources && ["overlays-tab", "playlists-tab", "galleries-tab", "runners-tab", "clip-layouts-tab"].includes(step.target)) {
				const trigger = [...document.querySelectorAll<HTMLElement>('[data-tour="resources-group"]')].find((node) => node.getClientRects().length && node.closest('[aria-expanded="false"]'));
				if (trigger) {
					requestedResources = true;
					(trigger.querySelector<HTMLElement>('[data-slot="sidebar-menu-trigger"]') ?? trigger).click();
					return;
				}
			}
			const ownsDialog = ownsModal(modal, element);
			const revealed = step.reveals ? document.querySelector(`[data-tour="${step.reveals}"]`) : null;
			const revealsExpectedDialog = Boolean((step.allowDialog || step.inDialog) && revealed && modal?.contains(revealed) && !revealed.closest('[data-exiting="true"]'));
			if (modal && !ownsDialog && !revealsExpectedDialog) {
				if (!suspended) {
					suspended = true;
					if (shown) preserveAria(element, () => spotlight.destroy());
					setPopoverHost(null);
					shown = false;
				}
				return;
			}
			if (step.dialogClosed && !element) {
				if (!advanced) {
					advanced = true;
					onNext();
				}
				return;
			}
			if (revealed && !revealed.closest('[data-exiting="true"]')) {
				if (!advanced) {
					advanced = true;
					onNext();
				}
				return;
			}
			if (step.inDialog && !ownsDialog) return;
			// Scrolling to a target inside a sheet or dialog would cut its entrance short.
			if (ownsDialog && element?.closest('[data-entering="true"], [data-exiting="true"]')) return;
			suspended = false;
			if (ownsDialog && modal) {
				guidedModal = modal;
				modal.dataset.tourGuidedDialog = "true";
			}
			if (step.action && ((element?.getAttribute("role") === "tab" && element.getAttribute("aria-selected") === "true") || (element?.getAttribute("aria-current") === "page" && !step.reveals))) {
				if (!advanced) {
					advanced = true;
					onNext();
				}
				return;
			}
			if (shown || disposed || !element) return;
			shown = true;
			element.scrollIntoView?.({ block: "center", behavior: "instant" });
			preserveAria(element, () =>
				spotlight.highlight({
					element,
					disableActiveInteraction: element.dataset.tourReadonly === "true",
					popover: {
						side: step.inDialog ? "right" : undefined,
						title: step.title,
						description: step.description,
						showButtons: [],
						nextBtnText: step.nextLabel ?? "Continue",
						closeBtnLabel: "Pause guide",
						onCloseClick: () => onPause("closed"),
						onNextClick: onConfirm ?? onNext,
						onPopoverRender: ({ wrapper, closeButton }) => {
							if (guidedModal) {
								guidedPopover = wrapper;
								guidedModal.appendChild(wrapper);
								restorePopoverScope();
							}
							wrapper.setAttribute("aria-label", step.title);
							closeButton.setAttribute("aria-label", "Pause guide");
							const host = document.createElement("div");
							wrapper.appendChild(host);
							setPopoverHost(host);
						},
					},
				}),
			);
		};
		const click = (event: MouseEvent) => {
			const control = target();
			if (suspended) return;
			if (step.pauseOnInteract && control && event.composedPath().includes(control)) {
				onPause("interaction");
				return;
			}
			if (step.action && !step.reveals && !step.dialogClosed && !advanced && target()?.getAttribute("role") !== "tab" && event.target instanceof Node && target()?.contains(event.target)) {
				advanced = true;
				onNext();
			}
		};
		document.addEventListener("click", click, true);
		const scroll = () => {
			if (step.inDialog && shown) spotlight.refresh();
		};
		document.addEventListener("scroll", scroll, true);
		const keydown = (event: KeyboardEvent) => {
			if (suspended) return;
			if (step.inDialog && event.key === "Tab") {
				// Keep Driver’s window-level Tab trap out of React Aria’s modal/grid navigation.
				event.stopPropagation();
				return;
			}
			if (document.querySelector(tourPopoverSelector)) {
				// Let native popover controls own Escape and Tab while they are open.
				if (event.key === "Tab") event.stopPropagation();
				return;
			}
			if (event.key !== "Escape" || document.querySelector(`${tourModalSelector}, #consent-banner-title`)) return;
			event.preventDefault();
			event.stopPropagation();
			onPause("escape");
		};
		document.addEventListener("keydown", keydown, true);

		const observer = new MutationObserver((mutations) => {
			// Reparenting the guide itself must not trigger another Driver refresh.
			if (mutations.every((mutation) => mutation.type === "childList" && [...mutation.addedNodes, ...mutation.removedNodes].every((node) => node === guidedPopover))) return;
			const modal = currentModal();
			if (modal && !ownsModal(modal, target())) {
				show();
				return;
			}
			if (shown && !target()) {
				if (step.dialogClosed || (step.reveals && document.querySelector(`[data-tour="${step.reveals}"]`))) {
					show();
					return;
				}
				if (step.destination) {
					missingTimer ??= setTimeout(() => {
						if (!disposed && !target()) onMissing();
					}, 8000);
				} else onMissing();
				return;
			}

			show();
			restorePopoverScope();
			if (shown) spotlight.refresh();
		});
		observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "data-tour", "aria-modal", "role", "aria-selected", "aria-current", "data-entering", "data-exiting", "inert", "aria-hidden"] });
		show();
		const timeout = window.setTimeout(() => {
			if (!shown && !suspended && !advanced) {
				show();
				if (!shown && !suspended && !advanced) onMissing();
			}
		}, 8000);
		return () => {
			disposed = true;
			document.removeEventListener("keydown", keydown, true);
			document.removeEventListener("click", click, true);
			document.removeEventListener("scroll", scroll, true);
			if (guidedModal) delete guidedModal.dataset.tourGuidedDialog;
			observer.disconnect();
			window.clearTimeout(timeout);
			clearTimeout(missingTimer);
			preserveAria(target(), () => spotlight.destroy());
		};
	}, [step.target, step.title, step.description, step.next, step.action, step.allowDialog, step.inDialog, step.dialogClosed, step.preserveFocus, step.destination, step.reveals, step.pauseOnInteract, step.nextLabel, onPause, onMissing, onNext, onPrevious, onConfirm]);
	return popoverHost && !step.preserveFocus
		? createPortal(
				<>
					<Button isIconOnly size='sm' variant='ghost' aria-label='Pause guide' className='absolute right-2 top-2' onPress={() => onPause("closed")}>
						<IconX size={16} />
					</Button>
					{(onPrevious || (step.next && !step.action) || onConfirm) && (
						<div className='mt-4 flex items-center justify-between gap-2'>
							{onPrevious ? (
								<Button size='sm' variant='secondary' data-tour-action='back' onPress={onPrevious}>
									Back
								</Button>
							) : (
								<span />
							)}
							{((step.next && !step.action) || onConfirm) && (
								<Button size='sm' variant='primary' data-tour-action='next' isDisabled={step.nextDisabled} onPress={onConfirm ?? onNext}>
									{step.nextLabel ?? "Continue"}
								</Button>
							)}
						</div>
					)}
				</>,
				popoverHost,
			)
		: null;
}
