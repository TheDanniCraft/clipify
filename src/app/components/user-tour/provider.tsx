"use client";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import DashboardUtilityPortal from "@components/dashboardUtilityPortal";
import { usePathname } from "next/navigation";
import { notify as addToast } from "@lib/toast";
import { trackEvent } from "@lib/analytics";
import { Accordion, Button, Checkbox, Popover, ProgressCircle } from "@heroui/react";
import { IconChevronRight, IconMinus, IconRotateClockwise } from "@tabler/icons-react";
import { saveUserTourEvent } from "@actions/userTour";
import { journeyGuidePercent, currentGuideStep, defaultProgress, shouldOfferGuideWelcome, guideLocation, journeys, parseProgress, storageKey, transition, tourModalSelector, tourPopoverSelector, type GuideEvent, type GuideProgress, type TaskId } from "@lib/userTour";
import { CONSENT_PREFERENCES_VISIBILITY_EVENT, type ConsentPreferencesVisibilityDetail } from "@lib/consent/events";
import "driver.js/dist/driver.css";
import "./user-tour.css";
import DashboardBillingNotice from "@components/dashboardBillingNotice";
import type { BillingNotice } from "@lib/billingNotice";
import DashboardContentHost from "@components/dashboardContentHost";
import type { DashboardContentItem } from "@lib/dashboardContent";
import type { AuthenticatedUser } from "@types";
import type { GuidePauseReason } from "./spotlight";

const pauseReasons = new Set<string>(["closed", "escape", "interaction", "consent_banner"] satisfies GuidePauseReason[]);
const guidedWelcome: DashboardContentItem = { key: "guided-welcome", title: "Welcome", headline: "Welcome to Clipify!", intro: "Let’s get your first overlay running.", highlight: { title: "Learn by doing", text: "Follow the real controls to create, configure and use your overlay." }, image: { src: "/clippy/Clippy.svg", alt: "Clippy, the Clipify mascot" }, actionLabel: "Start guided tour" };
const Spotlight = lazy(() => import("./spotlight"));
const UpgradeModal = lazy(() => import("@components/upgradeModal"));
type GuideContextValue = { report: (event: GuideEvent) => void; activeTask: TaskId | null; nextSetupTask: (typeof journeys)[0]["tasks"][number] | null; startSetup: () => void; resourceIds: { overlayId: string | null; playlistId: string | null } };
const GuideContext = createContext<GuideContextValue>({ report: () => undefined, activeTask: null, nextSetupTask: null, startSetup: () => undefined, resourceIds: { overlayId: null, playlistId: null } });
export const useUserTour = () => useContext(GuideContext);
export function PreviewTourCheckpoint({ ownerId, overlayId, count, isOpen }: { ownerId: string; overlayId: string; count: number; isOpen: boolean }) {
	const { report } = useUserTour();
	useEffect(() => {
		if (isOpen && count > 0) report({ type: "overlay.previewed", ownerId, id: overlayId, count });
	}, [report, ownerId, overlayId, count, isOpen]);
	return null;
}
function TaskCheckbox({ task, selected, current, onRequest, onConfirm, onRestore }: { task: { id: TaskId; title: string }; selected: boolean; current: boolean; onRequest: () => void; onConfirm: () => void; onRestore: () => void }) {
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLSpanElement>(null);
	return (
		<Popover
			isOpen={open}
			onOpenChange={(visible) => {
				if (!visible) setOpen(false);
			}}
		>
			<span ref={anchor} className='inline-flex shrink-0 pt-1'>
				<Checkbox
					aria-label={`Mark ${task.title} as done`}
					isSelected={selected && !current}
					isIndeterminate={current}
					variant='secondary'
					onChange={() => {
						if (selected && !current) onRestore();
						else {
							onRequest();
							setOpen(true);
						}
					}}
				>
					<Checkbox.Content>
						<Checkbox.Control className='border border-muted'>
							<Checkbox.Indicator />
						</Checkbox.Control>
					</Checkbox.Content>
				</Checkbox>
			</span>
			<Popover.Content triggerRef={anchor} placement='left' className='z-[1000000002] max-w-64'>
				<Popover.Dialog aria-label={`Skip ${task.title}?`} className='p-0'>
					<div className='space-y-3 p-4'>
						<Popover.Heading className='text-sm font-semibold'>Skip this task?</Popover.Heading>
						<p className='text-xs text-muted'>You can come back to this task whenever you like.</p>
						<div className='flex justify-end gap-2'>
							<Button size='sm' variant='tertiary' onPress={() => setOpen(false)}>
								Cancel
							</Button>
							<Button
								size='sm'
								onPress={() => {
									onConfirm();
									setOpen(false);
								}}
								data-tour-skip-confirm={task.id}
							>
								Skip task
							</Button>
						</div>
					</div>
				</Popover.Dialog>
			</Popover.Content>
		</Popover>
	);
}
/** Server state is authoritative. Browser storage is only imported once for older accounts. */
export function UserTourProvider({ accountId, children, setupAvailable = false, appearanceAvailable = true, initialProgress = defaultProgress(), importLegacy = false, dashboardContent = [], billingNotice, upgradeUser }: { accountId: string; children: ReactNode; setupAvailable?: boolean; appearanceAvailable?: boolean; initialProgress?: GuideProgress; importLegacy?: boolean; dashboardContent?: DashboardContentItem[]; billingNotice?: BillingNotice | null; upgradeUser?: AuthenticatedUser }) {
	const pathname = usePathname();

	const [progress, setProgress] = useState(() => (pathname !== "/dashboard" && !initialProgress.active ? { ...initialProgress, minimized: true } : initialProgress));
	const rawLocation = guideLocation(pathname);
	const location = rawLocation === "overlay" && pathname !== `/dashboard/overlay/${progress.overlayId}` ? "other" : rawLocation === "playlist" && pathname !== `/dashboard/playlist/${progress.playlistId}` ? "other" : rawLocation;
	const [hydrated, setHydrated] = useState(false);
	const [message, setMessage] = useState("");
	const [appearanceLocked, setAppearanceLocked] = useState(false);
	const [upgradeOpen, setUpgradeOpen] = useState(false);
	const [upgradeRequested, setUpgradeRequested] = useState(false);
	const [consentOpen, setConsentOpen] = useState(false);
	const [consentBanner, setConsentBanner] = useState(false);
	const [guideRequested, setGuideRequested] = useState(false);
	const [syncState, setSyncState] = useState<"idle" | "saving" | "error">("idle");
	const launcher = useRef<HTMLButtonElement>(null);
	const previousPath = useRef(pathname);
	const imported = useRef(false);
	const minimizeOnEntry = useRef(pathname !== "/dashboard" && !initialProgress.active);
	const pending = useRef<GuideEvent[]>([]);
	const processing = useRef(false);
	const mounted = useRef(true);
	const seenExpertAward = useRef(initialProgress.expertAwardedAt);
	const offerWelcome = pathname === "/dashboard" && shouldOfferGuideWelcome(progress);
	const seenCompletions = useRef(initialProgress.completed);
	const bottom = 96;
	const active = progress.active;
	const activeTask = active?.task ?? null;
	const step = currentGuideStep(progress);
	const allChaptersFinished = journeys.every((journey) => journey.tasks.every((task) => progress.completed.includes(task.id) || progress.skipped.includes(task.id)));
	const chapterInProgress = journeys.find((journey) => journey.tasks.some((task) => task.id === activeTask)) ?? journeys.find((journey) => journey.id === progress.journeyId);
	const defaultChapter = allChaptersFinished && !activeTask ? null : (chapterInProgress?.id ?? "overlay");
	const chapterKey = `${activeTask}:${progress.journeyId}:${allChaptersFinished}`;
	const [expanded, setExpanded] = useState<string | null>(defaultChapter);
	const [expandedFor, setExpandedFor] = useState(chapterKey);
	// Show the next chapter without starting its optional tour. An effect would also run after
	// mount and close a chapter the user has just opened.
	if (expandedFor !== chapterKey) {
		setExpandedFor(chapterKey);
		setExpanded(defaultChapter);
	}
	const drain = useCallback(async () => {
		if (processing.current) return;
		processing.current = true;
		if (mounted.current) setSyncState("saving");
		let cause: "network" | "rejected" = "network";
		let retried = false;
		try {
			while (pending.current.length) {
				let result: Awaited<ReturnType<typeof saveUserTourEvent>>;
				try {
					result = await saveUserTourEvent(accountId, pending.current[0]);
				} catch (error) {
					// Leaving a page or a dropped connection interrupts the request; the event stays queued.
					if (retried) throw error;
					retried = true;
					await new Promise((resolve) => setTimeout(resolve, 1000));
					continue;
				}
				if (!result.ok || result.accountId !== accountId) {
					cause = "rejected";
					throw new Error("Guide progress was not saved");
				}
				pending.current.shift();
				if (result.expertAwardedAt && !seenExpertAward.current) {
					seenExpertAward.current = result.expertAwardedAt;
					if (mounted.current) {
						setProgress((current) => ({ ...current, expertAwardedAt: result.expertAwardedAt, expertAwardVersion: 2 }));
						addToast({ title: "Clipify Expert unlocked!", color: "success" });
					}
				}
			}
			if (mounted.current) setSyncState("idle");
		} catch {
			trackEvent("setup_failed", { reason: "progress_save_failed", cause });
			if (mounted.current) setSyncState("error");
		} finally {
			processing.current = false;
		}
	}, [accountId]);
	const report = useCallback(
		(event: GuideEvent) => {
			if ("ownerId" in event && event.ownerId !== accountId) return;
			setProgress((current) => transition(current, event, accountId));
			pending.current.push(event);
			void drain();
		},
		[accountId, drain],
	);
	useLayoutEffect(() => {
		// The server snapshot is ready before any child action reports.
		// eslint-disable-next-line react-hooks/set-state-in-effect
		setHydrated(true);
	}, []);
	useEffect(() => {
		mounted.current = true;
		if (minimizeOnEntry.current) {
			minimizeOnEntry.current = false;
			report({ type: "panel", minimized: true });
		}
		if (importLegacy && !imported.current) {
			imported.current = true;
			try {
				const legacy = parseProgress(localStorage.getItem(storageKey(accountId)));
				// Import the old browser record once into the authoritative account state.
				// eslint-disable-next-line react-hooks/set-state-in-effect
				if (legacy.completed.length || legacy.skipped.length) report({ type: "legacy.import", completed: legacy.completed, skipped: legacy.skipped });
			} catch {
				/* Account progress remains available without browser storage. */
			}
		}
		return () => {
			mounted.current = false;
		};
	}, [accountId, importLegacy, report]);
	useEffect(() => {
		let frame = 0;
		const measure = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => setConsentBanner(Boolean(document.getElementById("consent-banner-title"))));
		};
		const observer = new MutationObserver(measure);
		observer.observe(document.body, { childList: true, subtree: true });
		measure();
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, []);
	useEffect(() => {
		for (const task of progress.completed) if (!seenCompletions.current.includes(task)) trackEvent("guide_task_completed", { journey: task.split(".")[0], task });
		seenCompletions.current = progress.completed;
	}, [progress.completed]);
	const pause = useCallback(
		(message = "", reason: GuidePauseReason | "consent_preferences" | "control_unavailable" = "closed") => {
			if (activeTask) trackEvent("guide_paused", { journey: activeTask.split(".")[0], task: activeTask, reason });
			setMessage(message);
			report({ type: "pause" });
			setTimeout(() => {
				const focusOwner = document.activeElement;
				if (document.querySelector(`${tourModalSelector}, ${tourPopoverSelector}`) || focusOwner?.id === "sentry-feedback" || focusOwner?.tagName === "IFRAME") return;
				if (launcher.current?.getClientRects().length) launcher.current.focus();
				else document.querySelector<HTMLButtonElement>('[aria-label="Toggle navigation"]')?.focus();
			}, 0);
		},
		[activeTask, report],
	);
	useEffect(() => {
		if (previousPath.current === pathname) return;
		previousPath.current = pathname;
		// Navigation is observed after the user follows normal app controls.
		report({ type: "location", location: guideLocation(pathname) });
	}, [pathname, active, report]);
	useEffect(() => {
		const change = (event: Event) => {
			const visible = (event as CustomEvent<ConsentPreferencesVisibilityDetail>).detail.visible;
			setConsentOpen(visible);
			if (visible && active && !active.paused) pause("", "consent_preferences");
		};
		window.addEventListener(CONSENT_PREFERENCES_VISIBILITY_EVENT, change);
		return () => window.removeEventListener(CONSENT_PREFERENCES_VISIBILITY_EVENT, change);
	}, [active, pause]);
	const start = (task: TaskId) => {
		if (task.startsWith("appearance.") && task !== "appearance.clip-filters" && !appearanceAvailable) {
			if (active && !active.paused) report({ type: "pause" });
			setMessage("Theme Studio requires Pro.");
			setAppearanceLocked(true);
			return;
		}
		setMessage("");
		setAppearanceLocked(false);
		const section = journeys.find((journey) => journey.tasks.some((item) => item.id === task));
		setExpanded(section?.id ?? "overlay");
		if (active?.task === task) report({ type: "resume", location, pickerOpen: Boolean(document.querySelector('[data-tour="playlist-clip-search"]')) });
		else report({ type: "start", task, location, pickerOpen: Boolean(document.querySelector('[data-tour="playlist-clip-search"]')) });
		trackEvent("guide_started", { journey: task.split(".")[0], task });
	};
	const onPause = useCallback(
		(reason?: unknown) => {
			const known = typeof reason === "string" && pauseReasons.has(reason) ? (reason as GuidePauseReason) : "closed";
			pause(known === "consent_banner" ? "Choose your privacy settings first, then click the task to continue." : "", known);
		},
		[pause],
	);
	const onMissing = useCallback(() => {
		trackEvent("setup_failed", { reason: "control_unavailable" });
		pause(step?.inDialog ? "Clip selection closed. Click the task to reopen it." : "That control isn't available here. Close any open dialog and try the task again.", "control_unavailable");
	}, [pause, step?.inDialog]);
	const onNext = useCallback(() => report({ type: "next" }), [report]);
	const onPrevious = useCallback(() => report({ type: "previous", location, pickerOpen: Boolean(document.querySelector('[data-tour="playlist-clip-search"]')) }), [report, location]);
	const isFinished = (task: TaskId) => progress.completed.includes(task) || progress.skipped.includes(task);
	const currentJourney = journeys.find((journey) => journey.id === (active?.task.split(".")[0] ?? progress.journeyId)) ?? journeys[0];
	const panelVisible = !progress.minimized && (!consentBanner || guideRequested);
	const launcherTitle = currentJourney.id === "overlay" ? "Get started" : currentJourney.title;
	const percentage = journeyGuidePercent(progress);
	const nextSetupTask = setupAvailable ? (journeys[0].tasks.find((task) => !isFinished(task.id)) ?? null) : null;
	return (
		<GuideContext.Provider value={{ report, activeTask, nextSetupTask, startSetup: () => nextSetupTask && start(nextSetupTask.id), resourceIds: { overlayId: progress.overlayId, playlistId: progress.playlistId } }}>
			{children}
			{hydrated && (
				<DashboardBillingNotice notice={billingNotice} user={upgradeUser} isVisible={!consentOpen && !consentBanner}>
					<DashboardContentHost
						isVisible={!consentOpen && !consentBanner}
						items={dashboardContent.length ? dashboardContent : offerWelcome ? [guidedWelcome] : []}
						onStartGuide={
							offerWelcome
								? () => {
										const task = journeys[0].tasks.find((item) => !isFinished(item.id));
										if (task) trackEvent("guide_started", { journey: "overlay", task: task.id, source: "welcome" });
										report({ type: "welcome.start", location: rawLocation });
									}
								: undefined
						}
						onDismissGuide={offerWelcome ? () => report({ type: "welcome.dismiss" }) : undefined}
					/>
				</DashboardBillingNotice>
			)}
			<span hidden data-guide-sync={syncState} />
			{/* Outside the launcher's portal: moving between sidebar hosts must not rebuild the open panel. */}
			{hydrated &&
				!consentOpen &&
				panelVisible &&
				createPortal(
					<section id='clipify-guide-panel' aria-label='Your Clipify guide' style={{ maxHeight: `calc(100dvh - ${bottom + 80}px)` }} className='user-tour-launcher fixed bottom-24 left-4 z-40 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-separator bg-surface p-4 text-foreground shadow-xl md:left-[17rem]'>
						<div className='mb-2 flex items-center justify-between gap-3'>
							<h2 className='font-semibold'>Get started</h2>
							<Button isIconOnly size='sm' variant='ghost' aria-label='Minimize guide' onPress={() => report({ type: "panel", minimized: true })}>
								<IconMinus size={16} />
							</Button>
						</div>
						{message && (
							<div className='mb-3 space-y-2 text-xs text-muted'>
								<p role='status'>{message}</p>
								{appearanceLocked && (
									<>
										<p>Match your stream with custom colors, fonts, and overlay layouts. Your current overlay keeps working on Free.</p>
										{upgradeUser ? (
											<Button
												size='sm'
												variant='secondary'
												onPress={() => {
													setUpgradeRequested(true);
													setUpgradeOpen(true);
												}}
											>
												Explore Theme Studio with Pro
											</Button>
										) : (
											<p>Ask the account owner about Pro access.</p>
										)}
									</>
								)}
							</div>
						)}
						{syncState === "error" && (
							<div role='status' className='mb-3 flex items-center justify-between gap-2 text-xs'>
								<span>Could not save progress.</span>
								<Button size='sm' variant='ghost' onPress={() => void drain()}>
									Retry
								</Button>
							</div>
						)}
						<Accordion allowsMultipleExpanded={false} expandedKeys={expanded ? new Set([expanded]) : new Set()} onExpandedChange={(keys) => setExpanded(keys.size ? String([...keys][0]) : null)}>
							{journeys.map((journey) => (
								<Accordion.Item key={journey.id} id={journey.id}>
									<Accordion.Heading>
										<Accordion.Trigger className='gap-2 py-3 text-sm'>
											<span className='flex-1 text-left'>{journey.title}</span>
											<span className='text-xs text-muted'>
												{journey.tasks.filter((task) => isFinished(task.id)).length}/{journey.tasks.length}
											</span>
											<Accordion.Indicator />
										</Accordion.Trigger>
									</Accordion.Heading>
									<Accordion.Panel>
										<Accordion.Body className='px-0 pb-2'>
											<ul className='space-y-1'>
												{journey.tasks.map((task) => {
													const current = activeTask === task.id;
													const finished = isFinished(task.id);
													const skipped = progress.skipped.includes(task.id);
													return (
														<li key={task.id} className={`flex items-start gap-3 rounded-lg px-2 py-2 ${current ? "bg-accent-soft" : ""}`}>
															<TaskCheckbox
																task={task}
																selected={finished}
																current={current}
																onRestore={() => report({ type: "task.restore", task: task.id })}
																onRequest={() => {
																	if (active && !active.paused) report({ type: "pause" });
																}}
																onConfirm={() => report({ type: "task.skip", task: task.id })}
															/>
															<Button aria-label={task.title} aria-describedby={skipped && !current ? `guide-task-${task.id}-status` : undefined} variant='ghost' className={`group h-auto min-w-0 flex-1 justify-between gap-2 whitespace-normal px-0 py-0.5 text-left text-sm ${finished && !current ? "text-muted" : ""}`} onPress={() => start(task.id)}>
																<span className='min-w-0'>
																	<span>{task.title}</span>
																	{skipped && !current && (
																		<span id={`guide-task-${task.id}-status`} className='ml-2 whitespace-nowrap text-sm font-medium text-foreground'>
																			Skipped
																		</span>
																	)}
																</span>
																{finished && !current ? <IconRotateClockwise size={14} className='shrink-0 opacity-50 group-hover:opacity-100' /> : <IconChevronRight size={14} className='shrink-0 opacity-50 group-hover:opacity-100' />}
															</Button>
														</li>
													);
												})}
											</ul>
										</Accordion.Body>
									</Accordion.Panel>
								</Accordion.Item>
							))}
						</Accordion>
					</section>,
					document.body,
				)}
			{hydrated && !consentOpen && (
				<DashboardUtilityPortal slot='guide'>
					<aside aria-label='Clipify guide' className='user-tour-launcher relative flex min-w-0 flex-col items-start'>
						<Button
							ref={launcher}
							data-tour='guide-launcher'
							aria-label={`${launcherTitle} · ${percentage}%`}
							aria-expanded={panelVisible}
							aria-controls='clipify-guide-panel'
							variant='ghost'
							fullWidth
							className='max-w-full justify-start gap-2 text-muted'
							onPress={() => {
								setGuideRequested(true);
								report({ type: "panel", minimized: panelVisible });
							}}
						>
							<ProgressCircle aria-label={`${currentJourney.title} progress`} value={percentage} size='sm' className='size-4 shrink-0'>
								<ProgressCircle.Track style={{ width: 16, height: 16 }}>
									<ProgressCircle.TrackCircle style={{ stroke: "var(--color-muted)", opacity: 0.45 }} />
									<ProgressCircle.FillCircle />
								</ProgressCircle.Track>
							</ProgressCircle>
							<span className='min-w-0 flex-1 truncate text-left'>{launcherTitle}</span>
							<span className='text-xs tabular-nums'>{`${percentage}%`}</span>
						</Button>
					</aside>
				</DashboardUtilityPortal>
			)}
			{hydrated && !consentOpen && !consentBanner && active && !active.paused && step && (
				<Suspense fallback={null}>
					<Spotlight key={`${active.task}:${active.index}:${active.navigation?.join(",")}:${step.target}`} step={step} onPause={onPause} onMissing={onMissing} onNext={onNext} onPrevious={active.index > 0 ? onPrevious : undefined} />
				</Suspense>
			)}
			{upgradeUser && upgradeRequested && (
				<Suspense fallback={null}>
					<UpgradeModal user={upgradeUser} isOpen={upgradeOpen} onOpenChange={setUpgradeOpen} source='upgrade_modal' feature='theme_studio' />
				</Suspense>
			)}
		</GuideContext.Provider>
	);
}
