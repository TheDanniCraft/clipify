"use client";
import ReauthenticationModal from "@components/reauthenticationModal";
import { useDeploymentDraft } from "@lib/deploymentDrafts";
import { isMissingServerActionError, requestDeploymentCheck } from "@lib/deployment";

import { formatDisplayDate } from "@lib/dateFormat";
import LocalizedDate from "@components/localizedDate";
import { validateAuth } from "@actions/auth";
import { getClipCacheStatus, getSettings, saveSettings } from "@actions/database";
import ConfirmModal from "@components/confirmModal";
import DashboardNavbar from "@components/dashboardNavbar";
import DashboardUserAvatar from "@components/dashboardUserAvatar";
import CodeSnippet from "@components/codeSnippet";
import FullscreenLoadingState from "@components/fullscreenLoadingState";
import { AuthenticatedUser, Plan, UserSettings } from "@types";
import { Alert, Button, Card, Separator, Form, Input, Link, Modal, Spinner, Switch, Tooltip, useOverlayState, TextField, TextArea, Label, Description, FieldError } from "@heroui/react";
import { notify as addToast } from "@lib/toast";

import { IconAlertTriangle, IconDatabase, IconDeviceFloppy, IconInfoCircle, IconMail, IconRefresh, IconShieldLock, IconTrash } from "@tabler/icons-react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { requestAccountDataExport, requestAccountDeletion } from "@actions/subscription";
import { forceRefreshOwnClipCache, getOwnClipForceRefreshStatus } from "@actions/twitch";
import { useNavigationGuard } from "nextjs-nav-guard";
import { getUpgradeCopy } from "@lib/upgradeCopy";
import UpgradeModal from "@components/upgradeModal";
import BrandSettingsPanel from "@components/settings/BrandSettingsPanel";
import BillingPanel from "./billing-panel";
import GiftsPanel from "./gifts-panel";
import ChatwootData from "@components/chatwootData";
import ControlledModal from "@components/controlledModal";
import CreatorAnalyticsCard from "@components/creator/CreatorAnalyticsCard";
import { settingsSection, type SettingsSection } from "@lib/dashboardSections";
import TeamSettingsPanel from "@components/settings/TeamSettingsPanel";
import { getFeatureAccess, getTrialDaysLeft, isReverseTrialActive } from "@lib/featureAccess";
import type { BillingCycle, PaywallSource } from "@actions/subscription";
import SecuritySettingsPanel from "./security-panel";
import ConnectedAppsPanel from "./connected-apps-panel";
import McpActivityPanel from "./mcp-activity-panel";
import LinkedAccountsPanel from "./linked-accounts-panel";
import DiscordAccountPanel from "./discord-account-panel";
import { OPEN_CONSENT_PREFERENCES_EVENT } from "@lib/consent/events";
import ClipCrawlSchedule, { type ClipCrawlScheduleJob } from "./clip-crawl-schedule";

type ClipCacheStatusState = {
	cachedClipCount: number;
	unavailableClipCount: number;
	oldestClipDate: string | null;
	lastIncrementalSyncAt: string | null;
	lastBackfillSyncAt: string | null;
	backfillComplete: boolean;
	estimatedCoveragePercent: number;
};

type ClipForceRefreshStatusState = {
	jobs?: ClipCrawlScheduleJob[];
	lastForcedAt: string | null;
	cooldownMs: number;
	nextAllowedAt: string;
	remainingMs: number;
	canRefresh: boolean;
} | null;

export default function SettingsPage() {
	const [user, setUser] = useState<AuthenticatedUser | null>(null);
	const { isOpen: upgradeModalIsOpen, open: upgradeModalOnOpen, setOpen: upgradeModalOnOpenChange } = useOverlayState();

	const params = useSearchParams();
	const sectionTab = settingsSection(params);
	const isBrandSection = sectionTab === "brand";
	const { isOpen: deleteModalIsOpen, open: deleteModalOnOpen, setOpen: deleteModalOnOpenChange } = useOverlayState();
	const { isOpen: exportModalIsOpen, open: exportModalOnOpen, setOpen: exportModalOnOpenChange } = useOverlayState();
	const [deletionChoice, setDeletionChoice] = useState<"paid_through" | "immediate">("paid_through");
	const [settings, setSettings] = useState<UserSettings | null>(null);
	const [baseSettings, setBaseSettings] = useState<UserSettings | null>(null);
	useDeploymentDraft(user && settings && baseSettings ? `settings:${user.id}` : null, settings ?? {}, baseSettings ?? {}, (draft, saved) => {
		setSettings(draft as UserSettings);
		setBaseSettings(saved as UserSettings);
	});

	const [clipCacheStatus, setClipCacheStatus] = useState<ClipCacheStatusState | null>(null);
	const [clipForceRefreshStatus, setClipForceRefreshStatus] = useState<ClipForceRefreshStatusState>(null);
	const [isForceRefreshing, setIsForceRefreshing] = useState(false);
	const [isRefreshingStats, setIsRefreshingStats] = useState(false);
	const [exportDownloadToken, setExportDownloadToken] = useState<string | null>(null);
	const [recentAuthAction, setRecentAuthAction] = useState<"export" | "deletion" | "download" | null>(null);

	const [isRequestingExport, setIsRequestingExport] = useState(false);
	const [isRequestingDeletion, setIsRequestingDeletion] = useState(false);

	const router = useRouter();
	const navigationGuardEnabled = useCallback(
		({ to, type }: { to: string; type: string }) => {
			if (["push", "replace", "popstate"].includes(type)) {
				const destination = new URL(to, window.location.href);
				if (destination.origin === window.location.origin && destination.pathname === "/dashboard/settings") return false;
			}
			return JSON.stringify(settings) !== JSON.stringify(baseSettings);
		},
		[settings, baseSettings],
	);
	const navGuard = useNavigationGuard({ enabled: navigationGuardEnabled });

	useEffect(() => {
		async function validateUser() {
			const user = await validateAuth();
			if (!user) {
				router.push("/logout");
				return;
			}

			setUser(user);
		}

		validateUser();
	}, [router]);

	const hasForceRefreshStatus = !!clipForceRefreshStatus;
	const canRefresh = clipForceRefreshStatus?.canRefresh;

	useEffect(() => {
		if (!hasForceRefreshStatus || canRefresh) return;
		const interval = setInterval(() => {
			setClipForceRefreshStatus((prev) => {
				if (!prev) return prev;
				const next = Math.max(0, prev.remainingMs - 1000);
				return {
					...prev,
					remainingMs: next,
					canRefresh: next <= 0,
				};
			});
		}, 1000);
		return () => clearInterval(interval);
	}, [canRefresh, hasForceRefreshStatus]);

	useEffect(() => {
		let cancelled = false;

		async function fetchSettings() {
			if (!user || isBrandSection) return;
			try {
				const fetchedSettings = await getSettings(user.id, true);
				if (cancelled) return;
				setSettings((previous) => (previous?.id === user.id ? previous : fetchedSettings));
				setBaseSettings((previous) => (previous?.id === user.id ? previous : fetchedSettings));
				const status = await getClipCacheStatus(user.id);
				if (cancelled) return;
				setClipCacheStatus(status);
				const forceStatus = await getOwnClipForceRefreshStatus();
				if (!cancelled) setClipForceRefreshStatus(forceStatus);
			} catch {
				if (!cancelled) {
					addToast({ title: "Settings could not be loaded", description: "Refresh the page or sign in again.", color: "danger" });
				}
			}
		}

		void fetchSettings();
		return () => {
			cancelled = true;
		};
	}, [user, isBrandSection]);

	useEffect(() => {
		if (!user || sectionTab !== "settings") return;
		let cancelled = false;
		let running = false;
		const interval = setInterval(async () => {
			if (document.visibilityState === "hidden" || running) return;
			running = true;
			try {
				const status = await getOwnClipForceRefreshStatus();
				if (!cancelled) setClipForceRefreshStatus(status);
			} catch {
				// Keep the last successful snapshot; the statistics button allows a retry.
			} finally {
				running = false;
			}
		}, 60_000);
		return () => {
			cancelled = true;
			clearInterval(interval);
		};
	}, [user, sectionTab]);

	const [upgradeFeature, setUpgradeFeature] = useState<string | null>(null);
	const upgradeIntent = useMemo<{ cycle: BillingCycle; source: PaywallSource; feature: string }>(() => {
		if (typeof window === "undefined") {
			return { cycle: "yearly", source: "upgrade_modal", feature: "account" };
		}
		const params = new URLSearchParams(window.location.search);
		const cycle = params.get("cycle");
		const source = params.get("source");
		const feature = params.get("feature");
		return {
			cycle: cycle === "monthly" || cycle === "yearly" ? cycle : ("yearly" as const),
			source: source === "pricing_page" || source === "upgrade_modal" || source === "paywall_banner" ? source : ("upgrade_modal" as const),
			feature: feature || "account",
		};
	}, []);
	const effectivePlan = user?.entitlements?.effectivePlan ?? user?.plan ?? Plan.Free;
	const canUpgradeFromBilling = user?.plan === Plan.Free;
	const receivesProductUpdates = Boolean(settings?.marketingOptIn);
	const creatorPageDiscoverable = settings?.creatorPageVisibility ? settings.creatorPageVisibility === "discoverable" : (settings?.showOnCommunityPage ?? false);
	const creatorSocialTitle = settings?.creatorPageSocialTitle?.trim() || `${user?.username ?? "Creator"}'s Twitch clips`;
	const creatorSocialDescription = settings?.creatorPageSocialDescription?.trim() || `Watch clips from ${user?.username ?? "this creator"} on Clipify.`;

	useEffect(() => {
		let cancelled = false;
		queueMicrotask(() => {
			if (cancelled) return;
			const params = new URLSearchParams(window.location.search);
			const reauthenticated = params.get("reauthenticated");
			const downloadToken = new URLSearchParams(window.location.hash.slice(1)).get("downloadExport");
			if (downloadToken && downloadToken.length <= 4096) {
				setExportDownloadToken(downloadToken);
				if (reauthenticated === "download") window.location.assign(new URL(`/api/account/export?token=${encodeURIComponent(downloadToken)}`, window.location.origin).href);
				else setRecentAuthAction("download");
				params.delete("downloadExport");
				window.history.replaceState(null, "", `/dashboard/settings${params.size ? `?${params}` : ""}`);
			}
			if (params.get("verification") === "failed") {
				addToast({ title: "Identity check was not completed", description: "Your action was not carried out. Please try again.", color: "warning" });
				params.delete("verification");
				window.history.replaceState(null, "", `/dashboard/settings${params.size ? `?${params}` : ""}`);
			}
			if (reauthenticated) {
				if (reauthenticated === "export") exportModalOnOpen();
				if (reauthenticated === "deletion") deleteModalOnOpen();
				addToast({ title: "Signed in again", description: "You can now continue with your account action.", color: "success" });
				params.delete("reauthenticated");
				router.replace(params.size ? `/dashboard/settings?${params.toString()}` : "/dashboard/settings");
			}
			const requestedTab = params.get("tab");
			if (requestedTab === "badges" || requestedTab === "achievements") router.replace("/dashboard/member-card");
		});
		return () => {
			cancelled = true;
		};
	}, [exportModalOnOpen, deleteModalOnOpen, router]);

	useEffect(() => {
		if (!user || typeof window === "undefined") return;
		const params = new URLSearchParams(window.location.search);
		if (!params.has("upgrade") || !canUpgradeFromBilling) return;
		upgradeModalOnOpen();
	}, [canUpgradeFromBilling, upgradeModalOnOpen, user]);

	const creatorAnalyticsAccess = user ? getFeatureAccess(user, "creator_page_analytics") : { allowed: false as const };
	const creatorSocialPreviewAccess = user ? getFeatureAccess(user, "creator_page_social_preview") : { allowed: false as const };
	const inTrial = user ? isReverseTrialActive(user) : false;
	const trialDaysLeft = user ? getTrialDaysLeft(user) : 0;
	const trialSummaryLabel = trialDaysLeft <= 1 ? "Ends today" : `${trialDaysLeft} days left`;
	const effectivePlanLabel = inTrial ? `Pro (trial ${trialSummaryLabel})` : effectivePlan === Plan.Pro ? "Pro" : "Free";

	if (!user) {
		return <FullscreenLoadingState message='Loading settings' />;
	}

	function isFormDirty() {
		return JSON.stringify(settings) !== JSON.stringify(baseSettings);
	}

	function formatStatusDate(value: string | null | undefined) {
		if (!value) return "Never";
		const parsed = new Date(value);
		if (Number.isNaN(parsed.getTime())) return "Unknown";
		return <LocalizedDate value={parsed} showTime />;
	}

	function formatDurationMs(value: number) {
		if (value <= 0) return "now";
		const totalSeconds = Math.ceil(value / 1000);
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor((totalSeconds % 3600) / 60);
		const seconds = totalSeconds % 60;
		if (hours > 0) return `${hours}h ${minutes}m`;
		if (minutes > 0) return `${minutes}m ${seconds}s`;
		return `${seconds}s`;
	}

	async function handleForceRefreshCache() {
		if (!user) return;
		try {
			setIsForceRefreshing(true);
			const result = await forceRefreshOwnClipCache();
			if (!result.ok) {
				addToast({
					title: result.reason === "in_progress" ? "Clip refresh is already running" : "Refresh cooldown active",
					description: `Try again in ${formatDurationMs(result.remainingMs)}.`,
					color: "warning",
				});
				const forceStatus = await getOwnClipForceRefreshStatus();
				setClipForceRefreshStatus(forceStatus);
				return;
			}

			addToast({
				title: "Clip refresh queued",
				description: "All your Twitch clips will be checked again. This takes longer for channels with many clips.",
				color: "success",
			});

			const [status, forceStatus] = await Promise.all([getClipCacheStatus(user.id), getOwnClipForceRefreshStatus()]);
			setClipCacheStatus(status);
			setClipForceRefreshStatus(forceStatus);
		} catch {
			addToast({
				title: "Error",
				description: "Failed to force refresh clip cache.",
				color: "danger",
			});
		} finally {
			setIsForceRefreshing(false);
		}
	}

	async function handleRefreshStats() {
		if (!user) return;
		try {
			setIsRefreshingStats(true);
			const [status, forceStatus] = await Promise.all([getClipCacheStatus(user.id), getOwnClipForceRefreshStatus()]);
			setClipCacheStatus(status);
			setClipForceRefreshStatus(forceStatus);
		} catch {
			addToast({
				title: "Error",
				description: "Failed to refresh clip cache statistics.",
				color: "danger",
			});
		} finally {
			setIsRefreshingStats(false);
		}
	}

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		try {
			event.preventDefault();
			addToast({
				title: "Saving...",
				color: "default",
			});

			if (!settings) return;
			const saved = await saveSettings(settings);
			const savedSettings = { ...settings, configurationRevision: saved.configurationRevision };
			setSettings(savedSettings);
			setBaseSettings(savedSettings);
			addToast({
				title: "Settings saved",
				description: "Your settings have been saved successfully.",
				color: "success",
			});
		} catch {
			addToast({
				title: "Error",
				description: "An error occurred while saving your settings. Please try again.",
				color: "danger",
			});
		}
	}

	function selectSection(section: SettingsSection) {
		const params = new URLSearchParams(window.location.search);
		if (section === "settings") params.delete("tab");
		else params.set("tab", section);
		router.push(params.size ? `/dashboard/settings?${params.toString()}` : "/dashboard/settings");
	}

	return (
		<>
			<ChatwootData user={user} />

			<DashboardNavbar user={user} title='Settings' tagline='Manage your settings'>
				<div className='mt-4 flex w-full flex-col gap-2'>
					<section aria-label='Settings content'>
						{sectionTab === "brand" ? (
							<BrandSettingsPanel key={user.id} user={user} />
						) : sectionTab === "team" ? (
							<TeamSettingsPanel embedded />
						) : sectionTab === "billing" ? (
							<BillingPanel user={user} />
						) : sectionTab === "gifts" ? (
							<GiftsPanel />
						) : sectionTab === "connections" ? (
							<div className='mt-4 space-y-4'>
								<LinkedAccountsPanel />
								<DiscordAccountPanel />
								<ConnectedAppsPanel />
								<McpActivityPanel />
							</div>
						) : sectionTab === "creator" ? (
							<Card className='mt-4'>
								<Card.Header>
									<p className='text-xl font-semibold'>Creator Page</p>
									<p className='text-sm text-muted'>Manage your public Clipify profile, discovery visibility, and analytics.</p>
								</Card.Header>
								<Separator />
								<Card.Content className='flex flex-col gap-6 p-6'>
									<Form className='flex w-full flex-col gap-6' onSubmit={handleSubmit}>
										<section className='space-y-4' aria-labelledby='creator-page-availability-heading'>
											<div>
												<h3 id='creator-page-availability-heading' className='text-base font-semibold'>
													Page availability
												</h3>
												<p className='text-xs text-muted'>Control your shareable Creator Page and the profile information shown on it.</p>
											</div>
											<div className='flex items-center justify-between gap-6'>
												<div className='min-w-0'>
													<p className='text-sm font-semibold'>Enable Creator Page</p>
													<p className='text-xs text-muted'>Your shareable Clipify profile with all cached clips, Twitch details, and live status.</p>
													{settings?.creatorPageEnabled !== false ? (
														<Link className='mt-2 text-xs' href={`/creators/${encodeURIComponent(user.username)}`} target='_blank' rel='noopener noreferrer'>
															Open Creator Page
															<Link.Icon />
														</Link>
													) : null}
												</div>
												<Switch isSelected={settings?.creatorPageEnabled !== false} isDisabled={!settings} aria-label='Enable creator page' onChange={(value) => settings && setSettings({ ...settings, creatorPageEnabled: value })}>
													<Switch.Content>
														<Switch.Control>
															<Switch.Thumb />
														</Switch.Control>
													</Switch.Content>
												</Switch>
											</div>
											<Separator />
											<div className='flex items-center justify-between gap-6'>
												<div className='min-w-0'>
													<p className='text-sm font-semibold'>Show Twitch bio</p>
													<p className='text-xs text-muted'>Use your Twitch channel description in the profile card.</p>
												</div>
												<Switch isSelected={settings?.creatorPageShowBio !== false} isDisabled={!settings || settings.creatorPageEnabled === false} aria-label='Show Twitch bio' onChange={(value) => settings && setSettings({ ...settings, creatorPageShowBio: value })}>
													<Switch.Content>
														<Switch.Control>
															<Switch.Thumb />
														</Switch.Control>
													</Switch.Content>
												</Switch>
											</div>
										</section>
										<Separator />
										<section className='space-y-4' aria-labelledby='creator-social-preview-heading'>
											<div>
												<h3 id='creator-social-preview-heading' className='text-base font-semibold'>
													Social preview
												</h3>
												<p className='text-xs text-muted'>Preview and customize how your Creator Page appears when its link is shared.</p>
											</div>
											<div className='grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.9fr)]'>
												{creatorSocialPreviewAccess.allowed ? (
													<div className='space-y-3'>
														<TextField value={settings?.creatorPageSocialTitle ?? ""} onChange={(value) => settings && setSettings({ ...settings, creatorPageSocialTitle: value })} variant='secondary' maxLength={120} isDisabled={!settings || settings.creatorPageEnabled === false}>
															<Label>Preview title</Label>
															<Input placeholder={`${user.username}'s Twitch clips`} />
															<Description>Optional, up to 120 characters.</Description>
														</TextField>
														<TextField value={settings?.creatorPageSocialDescription ?? ""} onChange={(value) => settings && setSettings({ ...settings, creatorPageSocialDescription: value })} variant='secondary' maxLength={240} isDisabled={!settings || settings.creatorPageEnabled === false}>
															<Label>Preview description</Label>
															<TextArea rows={3} placeholder={`Watch clips from ${user.username} on Clipify.`} />
															<Description>Optional, up to 240 characters.</Description>
														</TextField>
													</div>
												) : (
													<Alert status='warning'>
														<Alert.Content>
															<Alert.Title>Custom social previews are a Pro feature</Alert.Title>
															<Alert.Description>Upgrade to control the title and description shown when people share your Creator Page.</Alert.Description>
														</Alert.Content>
														<Button
															size='sm'
															variant='tertiary'
															onPress={() => {
																setUpgradeFeature("creator_social_preview");
																upgradeModalOnOpen();
															}}
														>
															Upgrade to Pro
														</Button>
													</Alert>
												)}
												<div className='overflow-hidden rounded-xl border border-default/60 bg-surface-secondary shadow-sm' aria-label='Social preview example'>
													<div className='relative aspect-[1.91/1] bg-background'>
														<Image src='/og-image.png' alt='Clipify social preview image' fill sizes='(min-width: 1024px) 40vw, 100vw' className='object-cover' />
													</div>
													<div className='space-y-1 p-4'>
														<p className='line-clamp-2 text-sm font-semibold'>{creatorSocialTitle}</p>
														<p className='line-clamp-2 text-xs text-muted'>{creatorSocialDescription}</p>
														<p className='pt-1 text-[11px] uppercase tracking-wide text-muted'>clipify.us</p>
													</div>
												</div>
											</div>
										</section>
										<Separator />
										<p className='text-xs text-muted'>
											Search-engine and Clipify Discovery visibility is managed under <Link onPress={() => selectSection("settings")}>Settings</Link>.
										</p>
										<Button fullWidth type='submit' isDisabled={!isFormDirty()} aria-label='Save Creator Page Settings' variant='primary'>
											<IconDeviceFloppy /> Save Creator Page Settings
										</Button>
									</Form>
									<Separator />
									<div>
										<h3 className='mb-3 text-base font-semibold'>Creator Page Analytics</h3>
										<CreatorAnalyticsCard
											allowed={creatorAnalyticsAccess.allowed}
											onUpgrade={() => {
												setUpgradeFeature("creator_analytics");
												upgradeModalOnOpen();
											}}
										/>
									</div>
								</Card.Content>
							</Card>
						) : (
							<Card className='mt-4'>
								<Card.Header className='flex flex-row flex-wrap items-center justify-between gap-4'>
									<div data-tour='settings-overview' className='flex items-center gap-3'>
										<DashboardUserAvatar username={user.username} avatar={user.avatar} />
										<div>
											<p className='text-2xl font-bold'>{user.username}</p>
											<p className='text-sm font-bold text-muted'>
												<span>Plan:</span> <span className={`${effectivePlan === Plan.Free ? "text-success-soft-foreground" : "text-accent-soft-foreground"}`}>{effectivePlanLabel}</span>
											</p>
										</div>
									</div>
									<div className='flex max-w-full min-w-0 items-center gap-2 sm:max-w-sm'>
										<div className='min-w-0 overflow-hidden'>
											<CodeSnippet className='w-full min-w-0' size='sm' symbol='User ID:' preClassName='overflow-hidden whitespace-nowrap'>
												{user.id}
											</CodeSnippet>
										</div>
										<Tooltip delay={0}>
											<Button isIconOnly size='sm' variant='ghost' aria-label='About your user ID'>
												<IconInfoCircle size={20} className='text-muted' aria-hidden='true' />
											</Button>
											<Tooltip.Content>If you contact support, please specify this user ID.</Tooltip.Content>
										</Tooltip>
									</div>
								</Card.Header>
								<Card.Content className='px-6 pt-0 pb-6'>
									<Separator className='my-6' />

									<div className='space-y-6'>
										<section className='space-y-3'>
											<div className='flex items-center justify-between gap-3'>
												<div className='flex items-center gap-2'>
													<IconDatabase className='text-muted' />
													<div>
														<p className='font-semibold text-sm'>Clip crawl status</p>
														<p className='text-xs text-muted'>Your clip cache is checked in the background about every minute.</p>
													</div>
												</div>
												<span className={`text-xs font-semibold ${clipCacheStatus?.backfillComplete ? "text-success-soft-foreground" : "text-warning-soft-foreground"}`}>{clipCacheStatus?.backfillComplete ? "Complete" : "Syncing"}</span>
											</div>
											<div className='flex flex-wrap items-center justify-between gap-2'>
												<p className='text-xs text-muted'>Manual refresh: {clipForceRefreshStatus?.canRefresh ? "available now" : `available in ${formatDurationMs(clipForceRefreshStatus?.remainingMs ?? 0)}`}</p>
												<div className='flex items-center gap-2'>
													<Tooltip delay={0}>
														<Button isIconOnly size='sm' variant='tertiary' onPress={handleRefreshStats} isPending={isRefreshingStats} aria-label='Refresh statistics'>
															{isRefreshingStats ? <Spinner color='current' size='sm' /> : <IconRefresh size={18} />}
														</Button>
														<Tooltip.Content>Refresh statistics</Tooltip.Content>
													</Tooltip>
													<Button size='sm' variant='danger' className='font-semibold' isPending={isForceRefreshing} isDisabled={isForceRefreshing || !clipForceRefreshStatus?.canRefresh} onPress={handleForceRefreshCache}>
														{isForceRefreshing ? <Spinner color='current' size='sm' /> : null}
														Force Refresh Cache
													</Button>
												</div>
											</div>
											<div className='h-2 w-full overflow-hidden rounded-full bg-default'>
												<div className='h-full bg-gradient-to-r from-brand-700 to-brand-400' style={{ width: `${clipCacheStatus?.estimatedCoveragePercent ?? 0}%` }} />
											</div>
											<p className='text-xs text-muted'>Cached clips are stored clip records used by the player so playback works quickly without refetching everything from Twitch on each request.</p>
											<ClipCrawlSchedule jobs={clipForceRefreshStatus?.jobs} />
											<div className='grid grid-cols-1 gap-2 text-xs text-muted md:grid-cols-2'>
												<p>
													<span className='font-semibold'>Backfill progress (estimate):</span> {clipCacheStatus?.estimatedCoveragePercent ?? 0}%
												</p>
												<p>
													<span className='font-semibold'>Cached clips:</span> {clipCacheStatus?.cachedClipCount ?? 0}
												</p>
												<p>
													<span className='font-semibold'>Unavailable clips:</span> {clipCacheStatus?.unavailableClipCount ?? 0}
												</p>
												<p>
													<span className='font-semibold'>Oldest cached clip:</span> {formatStatusDate(clipCacheStatus?.oldestClipDate)}
												</p>
												<p>
													<span className='font-semibold'>Last fresh sync:</span> {formatStatusDate(clipCacheStatus?.lastIncrementalSyncAt)}
												</p>
												<p>
													<span className='font-semibold'>Last backfill sync:</span> {formatStatusDate(clipCacheStatus?.lastBackfillSyncAt)}
												</p>
												<p>
													<span className='font-semibold'>Last manual refresh:</span> {formatStatusDate(clipForceRefreshStatus?.lastForcedAt)}
												</p>
											</div>
										</section>

										<Separator />

										<Form className='flex w-full flex-col gap-4' onSubmit={handleSubmit}>
											<TextField fullWidth variant='secondary' type='text' isRequired>
												<Label>Command Prefix</Label>
												<Input
													className='w-full'
													value={settings?.prefix || ""}
													maxLength={3}
													onChange={(e) => {
														if (!settings) {
															return;
														}
														const value = e.target.value.trim();
														if (value.length <= 3) {
															setSettings({ ...settings, prefix: value });
														}
													}}
												/>
												<Description>Maximum of 3 characters. This prefix will be used for all bot commands.</Description>
												<FieldError />
											</TextField>
											<Card variant='secondary' className='w-full'>
												<Card.Content>
													<div className='flex items-center justify-between gap-4'>
														<div>
															<p className='font-semibold text-sm'>Email Preferences</p>
															<p className='text-xs text-muted'>Product updates and occasional special offers.</p>
														</div>
														<Switch
															isSelected={receivesProductUpdates}
															isDisabled={!settings}
															aria-label='Receive emails'
															onChange={(value) => {
																if (!settings) {
																	return;
																}
																setSettings({
																	...settings,
																	marketingOptIn: value,
																	marketingOptInSource: value ? "settings_page_explicit_optin" : "settings_page_optout",
																});
															}}
														>
															<Switch.Content>
																<Switch.Control>
																	<Switch.Thumb />
																</Switch.Control>
															</Switch.Content>
														</Switch>
													</div>
													<p className='mt-2 text-xs text-muted'>Opt out anytime here or by using the unsubscribe link in any email.</p>
													{settings?.marketingOptInAt && <p className='mt-1 text-xs text-muted'>Consent recorded on {<LocalizedDate value={settings.marketingOptInAt} showTime />}.</p>}
												</Card.Content>
											</Card>
											<Card variant='secondary' className='w-full'>
												<Card.Content>
													<div className='flex items-center justify-between gap-4'>
														<div className='min-w-0'>
															<p className='text-sm font-semibold'>Search engines and Clipify Discovery</p>
															<p className='text-xs text-muted'>Controls whether your Creator Page appears in search, the sitemap, and Clipify discovery. The direct URL continues to work when disabled.</p>
														</div>
														<Switch isSelected={creatorPageDiscoverable} isDisabled={!settings || settings.creatorPageEnabled === false} aria-label='Appear in search engines and Clipify Discovery' onChange={(value) => settings && setSettings({ ...settings, showOnCommunityPage: value, creatorPageVisibility: value ? "discoverable" : "unlisted" })}>
															<Switch.Content>
																<Switch.Control>
																	<Switch.Thumb />
																</Switch.Control>
															</Switch.Content>
														</Switch>
													</div>
													<p className='mt-2 text-xs text-muted'>
														Creator Page availability and profile content are configured in the <Link onPress={() => selectSection("creator")}>Creator Page settings</Link>.
													</p>
												</Card.Content>
											</Card>
											<SecuritySettingsPanel />
											<Card variant='secondary' className='w-full'>
												<Card.Content>
													<div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
														<div>
															<p className='text-sm font-semibold'>Team access</p>
															<p className='text-xs text-muted'>Invite team members and assign preset or custom permissions.</p>
														</div>
														<Button variant='secondary' onPress={() => selectSection("team")}>
															Manage team
														</Button>
													</div>
												</Card.Content>
											</Card>

											<Button fullWidth type='submit' isDisabled={!isFormDirty()} aria-label='Save Settings' variant='primary'>
												{<IconDeviceFloppy />}
												Save Settings
											</Button>
										</Form>
										<Separator className='my-4' />
										<div className='flex  flex-col gap-2 justify-end'>
											<Button fullWidth type='button' variant='secondary' onPress={() => window.dispatchEvent(new CustomEvent(OPEN_CONSENT_PREFERENCES_EVENT))}>
												<IconShieldLock aria-hidden='true' />
												Privacy preferences
											</Button>
											<Button fullWidth variant='secondary' aria-label='Export Account Data' onPress={exportModalOnOpen}>
												<IconDatabase />
												Request Account Data
											</Button>
											<Button fullWidth onPress={deleteModalOnOpen} variant='danger'>
												{<IconTrash />}
												Schedule Account Deletion
											</Button>
											<span className='text-sm text-muted'>Account deletion keeps your resources recoverable for 30 days before permanent erasure.</span>
										</div>
									</div>
								</Card.Content>
							</Card>
						)}
					</section>
				</div>
			</DashboardNavbar>

			<ControlledModal variant='blur' isOpen={navGuard.active} onClose={navGuard.reject}>
				<Modal.Header>
					<Modal.Heading className='flex items-center'>
						<IconAlertTriangle className='mr-2' />
						Unsaved Changes
					</Modal.Heading>
				</Modal.Header>
				<Modal.Body>
					<p className='text-sm text-foreground'>
						You&apos;ve made changes to your <span className='font-semibold text-foreground'> settings</span> that haven&apos;t been saved. If you go back now, <span className='font-semibold text-danger-soft-foreground'>those changes will be lost</span>.
						<br />
						<br />
						<span className='font-semibold text-foreground'>Do you want to continue without saving?</span>
					</p>
				</Modal.Body>
				<Modal.Footer>
					<Button variant='tertiary' onPress={navGuard.reject} aria-label='Cancel'>
						Cancel
					</Button>
					<Button onPress={navGuard.accept} aria-label='Discard Changes' variant='danger'>
						Discard changes
					</Button>
				</Modal.Footer>
			</ControlledModal>

			<UpgradeModal key={`plan-${upgradeIntent.source}-${upgradeFeature ?? upgradeIntent.feature}-${upgradeIntent.cycle}`} isOpen={upgradeModalIsOpen} onOpenChange={upgradeModalOnOpenChange} user={user} title={getUpgradeCopy(upgradeFeature ?? upgradeIntent.feature)?.title ?? "Upgrade Account"} source={upgradeIntent.source} feature={upgradeFeature ?? upgradeIntent.feature} initialBillingCycle={upgradeIntent.cycle} mode='plan' />

			<ConfirmModal
				isOpen={deleteModalIsOpen}
				isPending={isRequestingDeletion}
				onOpenChange={deleteModalOnOpenChange}
				keyword={user.username}
				title='Schedule account deletion'
				confirmLabel={deletionChoice === "paid_through" ? "Schedule deletion" : "Delete after confirmation"}
				content={
					<div className='space-y-4'>
						<p className='text-sm'>Choose when dashboard, overlay, and integration suspension begins. Stripe remains responsible for billing lifecycle messages; Clipify sends recovery and data-deletion reminders.</p>
						<div className='grid gap-2'>
							<Button variant={deletionChoice === "paid_through" ? "primary" : "secondary"} onPress={() => setDeletionChoice("paid_through")}>
								After paid access ends (recommended)
							</Button>
							<p className='text-xs text-muted'>Renewal stops and suspension starts on the paid-through date. If there is no paid period, suspension starts now.</p>
							<Button variant={deletionChoice === "immediate" ? "danger" : "secondary"} onPress={() => setDeletionChoice("immediate")}>
								Suspend now
							</Button>
							<p className='text-xs text-muted'>Sessions are revoked immediately. Billing ends under the displayed cancellation and refund policy; resources remain recoverable for 30 days.</p>
						</div>
					</div>
				}
				onConfirm={async () => {
					setIsRequestingDeletion(true);
					try {
						const result = await requestAccountDeletion(deletionChoice);
						if (!result.success) {
							deleteModalOnOpenChange(false);
							setRecentAuthAction("deletion");
							return;
						}
						if (result.status === "suspended") {
							window.location.replace("/logout?returnUrl=%2Fdashboard%2Fsettings%2Faccount%2Frecovery");
							return;
						}
						deleteModalOnOpenChange(false);
						addToast({ title: "Deletion scheduled", description: `Access remains available until ${formatDisplayDate(result.suspensionAt, undefined, { hour: "2-digit", minute: "2-digit" })}.`, color: "success" });
					} catch {
						addToast({ title: "Deletion was not scheduled", description: "Please retry or contact support.", color: "danger" });
					} finally {
						setIsRequestingDeletion(false);
					}
				}}
			/>

			<ControlledModal variant='blur' isOpen={exportModalIsOpen} onClose={() => exportModalOnOpenChange(false)}>
				<Modal.Header>
					<Modal.Icon className='bg-accent-soft text-accent-soft-foreground'>
						<IconShieldLock aria-hidden='true' />
					</Modal.Icon>
					<Modal.Heading>Request your Clipify data</Modal.Heading>
				</Modal.Header>
				<Modal.Body className='space-y-4'>
					<p className='text-sm text-foreground'>We&apos;ll email a download link to your verified account email. The link expires after three days. Downloading the ZIP requires a recent sign-in to this Clipify account.</p>
					<Alert status='warning' className='bg-surface-secondary'>
						<Alert.Content>
							<Alert.Title>Keep the package private</Alert.Title>
							<Alert.Description>The ZIP contains your profile, settings, stored clip metadata, activity, consent, billing and connected-app records, plus stored OAuth and session credentials, overlay secrets, Runner tokens and stream keys. Keep it private and never share credential values. Server-wide keys and other users’ unrelated private data are excluded.</Alert.Description>
						</Alert.Content>
					</Alert>
				</Modal.Body>
				<Modal.Footer>
					<Button variant='tertiary' onPress={() => exportModalOnOpenChange(false)} isDisabled={isRequestingExport}>
						Cancel
					</Button>
					<Button
						variant='primary'
						isPending={isRequestingExport}
						onPress={async () => {
							setIsRequestingExport(true);
							try {
								const result = await requestAccountDataExport();
								if (!result.success) {
									if (result.code === "REAUTHENTICATION_REQUIRED") {
										exportModalOnOpenChange(false);
										setRecentAuthAction("export");
									} else if (result.code === "EMAIL_CONFIRMATION_REQUIRED") {
										addToast({ title: "Confirm your email first", description: "We send the download link by email. Confirm your email in Sign-in & security.", color: "warning" });
									} else {
										addToast({ title: "Export request failed", description: "You can request up to three exports per day.", color: "warning" });
									}
									return;
								}
								exportModalOnOpenChange(false);
								addToast({ title: "Data export requested", description: `We sent the download link to ${result.email}. It expires ${formatDisplayDate(result.expiresAt, undefined, { hour: "2-digit", minute: "2-digit" })}.`, color: "success" });
							} catch (error) {
								if (isMissingServerActionError(error)) {
									exportModalOnOpenChange(false);
									requestDeploymentCheck();
									return;
								}
								addToast({ title: "Export request failed", description: error instanceof Error && error.message === "EXPORT_RATE_LIMITED" ? "You can request up to three exports per day." : "Please retry or contact support.", color: "danger" });
							} finally {
								setIsRequestingExport(false);
							}
						}}
					>
						<IconMail aria-hidden='true' /> Email download link
					</Button>
				</Modal.Footer>
			</ControlledModal>

			<ReauthenticationModal isOpen={recentAuthAction !== null} onClose={() => setRecentAuthAction(null)} callbackURL={`/dashboard/settings?reauthenticated=${recentAuthAction ?? "sensitive-action"}${recentAuthAction === "download" && exportDownloadToken ? `#downloadExport=${encodeURIComponent(exportDownloadToken)}` : ""}`} errorCallbackURL='/dashboard/settings?verification=failed' />
		</>
	);
}
