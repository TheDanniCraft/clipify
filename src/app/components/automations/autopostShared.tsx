"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Chip, Label, ListBox, Select, Skeleton, Switch, Table, Tabs, Description } from "@heroui/react";
import { IconBolt, IconExternalLink } from "@tabler/icons-react";
import { connectAutopostAccountAction, getAutopostOverview, saveAutopostSettingsAction, updateAutopostPostsAction } from "@actions/automations";
import { connectRunnerStreamingProvider } from "@actions/runner";
import type { AutopostProvider, AutopostSettings } from "@lib/autopost";
import { trackProductEvent } from "@lib/analytics";
import { notify } from "@lib/toast";
import DashboardEditorLayout from "@components/dashboardEditorLayout";
import LocalizedDate from "@components/localizedDate";
import AutopostApprovalModal, { type ApprovalPost } from "./autopostApprovalModal";
import { autopostPlatforms } from "./autopostPlatforms";

export type Overview = Extract<Awaited<ReturnType<typeof getAutopostOverview>>, { success: true }>;
export type Destination = Overview["destinations"][number];
type Post = Overview["posts"][number];

const statusLabels: Record<string, { label: string; color: "default" | "accent" | "success" | "warning" | "danger" }> = {
	awaiting_approval: { label: "Waiting for you", color: "warning" },
	queued: { label: "Queued", color: "default" },
	claimed: { label: "Posting", color: "accent" },
	processing: { label: "Processing", color: "accent" },
	posted: { label: "Posted", color: "success" },
	failed: { label: "Failed", color: "danger" },
	dismissed: { label: "Not posted", color: "default" },
};
const errorText: Record<string, string> = {
	twitch_reconnect_required: "Reconnect Twitch so Clipify can download your clips.",
	youtube_reconnect_required: "Reconnect your YouTube channel.",
	tiktok_reconnect_required: "Reconnect your TikTok account.",
	instagram_reconnect_required: "Reconnect your Instagram account.",
	tiktok_private_account_required: "TikTok has not approved Clipify yet, so it only accepts posts to private accounts. Set your TikTok account to private and try again.",
	tiktok_post_limit: "Your account reached TikTok's daily limit for posts from apps. Try again tomorrow.",
	instagram_post_limit: "Your account reached Instagram's daily limit for posts from apps. Try again tomorrow.",
	tiktok_user_cap: "Too many creators posted to TikTok with Clipify today. Try again tomorrow.",
	tiktok_domain_unverified: "TikTok cannot collect videos from Clipify right now. Try again later.",
	discord_channel_unavailable: "Clipify's bot cannot post in that channel. Check its permissions.",
	youtube_quota: "Clipify reached today's YouTube upload limit. This clip goes up after the daily reset.",
	youtube_channel_limit: "Your channel reached YouTube's daily upload limit. Clipify tries again in a few hours.",
	clip_unavailable: "The clip is no longer available on Twitch.",
	automation_disabled: "The automation was turned off.",
	expired: "This post waited longer than a day, so Clipify did not send it anymore.",
	interrupted: "Clipify was interrupted while sending this post. Check the platform before you try again, it may already be there.",
	processing_timeout: "The platform is still processing the video. Try again later to check it.",
	twitch_token_unavailable: "Twitch did not let Clipify download the clip. If this keeps happening, reconnect Twitch.",
	tiktok_token_unavailable: "TikTok did not let Clipify in. If this keeps happening, reconnect your TikTok account.",
	connection_missing: "The account is no longer connected. Connect it again.",
	discord_channel_missing: "Choose a Discord channel first.",
	creator_unavailable: "This Clipify account cannot post right now.",
	render_failed: "Clipify could not create the video for this clip.",
	instagram_professional_required: "Instagram only allows Professional accounts.",
};
const describeError = (code: string | null) => (code ? (errorText[code] ?? "The platform did not accept the post. Try again later.") : null);

export function SelectField<T extends string>({ label, value, onChange, options, isDisabled, description }: { label: string; value: T | null; onChange: (value: T) => void; options: { id: T; label: string }[]; isDisabled?: boolean; description?: string }) {
	return (
		<Select variant='secondary' value={value ?? ""} onChange={(next) => onChange(String(next) as T)} isDisabled={isDisabled} placeholder='Choose'>
			<Label>{label}</Label>
			<Select.Trigger>
				<Select.Value />
				<Select.Indicator />
			</Select.Trigger>
			{description ? <Description>{description}</Description> : null}
			<Select.Popover>
				<ListBox>
					{options.map((option) => (
						<ListBox.Item key={option.id} id={option.id} textValue={option.label}>
							<ListBox.ItemIndicator />
							<Label>{option.label}</Label>
						</ListBox.Item>
					))}
				</ListBox>
			</Select.Popover>
		</Select>
	);
}

/** Loads the automation, keeps an unsaved draft and connects accounts in a popup. */
export function useAutopost(ownerId: string) {
	const [overview, setOverview] = useState<Overview | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [draft, setDraft] = useState<{ enabled: boolean; settings: AutopostSettings; revision: number } | null>(null);
	const [saving, setSaving] = useState(false);
	const popup = useRef<Window | null>(null);

	const apply = useCallback((result: Awaited<ReturnType<typeof getAutopostOverview>> | null) => {
		if (!result?.success) {
			setLoadError(result?.error ?? "Automations could not be loaded. Please try again.");
			return;
		}
		setLoadError(null);
		setOverview(result);
		setDraft((current) => (current && current.revision === result.automation.revision ? current : { enabled: result.automation.enabled, settings: result.automation.settings, revision: result.automation.revision }));
	}, []);
	const load = useCallback(
		() =>
			getAutopostOverview(ownerId)
				.catch(() => null)
				.then(apply),
		[ownerId, apply],
	);

	useEffect(() => {
		void getAutopostOverview(ownerId)
			.catch(() => null)
			.then(apply);
	}, [apply, ownerId]);

	useEffect(() => {
		const receive = (event: MessageEvent) => {
			if (event.origin !== window.location.origin || event.source !== popup.current) return;
			if (event.data?.type !== "autopost-connection" && event.data?.type !== "runner-provider-connection") return;
			popup.current = null;
			if (!event.data.success) notify({ title: "Account not connected", description: typeof event.data.message === "string" ? event.data.message : "Try connecting it again.", color: "danger" });
			void load();
		};
		window.addEventListener("message", receive);
		return () => window.removeEventListener("message", receive);
	}, [load]);

	const dirty = useMemo(() => Boolean(overview && draft && (draft.enabled !== overview.automation.enabled || JSON.stringify(draft.settings) !== JSON.stringify(overview.automation.settings))), [overview, draft]);
	const updateSettings = (patch: Partial<AutopostSettings>) => setDraft((current) => (current ? { ...current, settings: { ...current.settings, ...patch } } : current));

	const save = async () => {
		if (!draft) return;
		setSaving(true);
		const result = await saveAutopostSettingsAction({ ownerId, enabled: draft.enabled, settings: draft.settings, expectedRevision: draft.revision }).catch(() => null);
		setSaving(false);
		if (!result?.success) {
			notify({ title: "Settings not saved", description: result?.error ?? "Please try again.", color: "danger" });
			return;
		}
		if (draft.enabled && !overview?.automation.enabled) trackProductEvent("automation_enabled", { automation: "autopost", destinations: overview?.destinations.length ?? 0 });
		setDraft({ ...draft, revision: result.revision });
		notify({ title: "Automation saved", color: "success" });
		await load();
	};

	/** Starts posting with the saved settings; changes that are still being edited stay in the form. */
	const turnOn = async () => {
		if (!overview || !draft) return;
		setSaving(true);
		const result = await saveAutopostSettingsAction({ ownerId, enabled: true, settings: overview.automation.settings, expectedRevision: overview.automation.revision }).catch(() => null);
		setSaving(false);
		if (!result?.success) {
			notify({ title: "Automation not turned on", description: result?.error ?? "Please try again.", color: "danger" });
			return;
		}
		trackProductEvent("automation_enabled", { automation: "autopost", destinations: overview.destinations.length });
		setDraft({ ...draft, enabled: true, revision: result.revision });
		notify({ title: "Automation turned on", color: "success" });
		await load();
	};

	const connect = async (provider: AutopostProvider) => {
		const opened = window.open("about:blank", "clipify-autopost-connect", "popup,width=520,height=720");
		const result = provider === "youtube" ? await connectRunnerStreamingProvider({ ownerId, provider: "youtube" }).catch(() => null) : await connectAutopostAccountAction({ ownerId, provider }).catch(() => null);
		if (!result?.success || !("url" in result) || !opened) {
			opened?.close();
			notify({ title: "Could not start the connection", description: result && !result.success ? result.error : "Allow pop-ups for Clipify and try again.", color: "danger" });
			return;
		}
		opened.location.href = result.url;
		popup.current = opened;
	};

	return { overview, draft, setDraft, loadError, load, dirty, updateSettings, saving, save, turnOn, connect };
}

/** A place only posts while the whole automation is on, so its own switch is not enough to call it active. */
export function destinationStatus(destination: { enabled: boolean; needsPro: boolean }, automationEnabled: boolean) {
	if (!destination.enabled) return { label: "Paused", color: "default" as const };
	if (destination.needsPro) return { label: "Needs Pro", color: "warning" as const };
	return automationEnabled ? { label: "Active", color: "success" as const } : { label: "Off", color: "warning" as const };
}

/** Says why nothing is posted or can be changed, and starts an automation that is only set up. */
export function AutopostStatusAlert({ autopost }: { autopost: ReturnType<typeof useAutopost> }) {
	const { overview, saving, turnOn } = autopost;
	if (overview && !overview.canEdit)
		return (
			<Alert status='default'>
				<Alert.Indicator />
				<Alert.Content>
					<Alert.Title>You can view this automation, but not change it</Alert.Title>
					<Alert.Description>Ask the channel owner for permission to edit the creator profile.</Alert.Description>
				</Alert.Content>
			</Alert>
		);
	if (!overview || overview.automation.enabled || !overview.destinations.some((destination) => destination.enabled)) return null;
	return (
		<Alert status='warning'>
			<Alert.Indicator />
			<Alert.Content>
				<Alert.Title>Posting is turned off</Alert.Title>
				<Alert.Description>Turn it on to post clips after your next stream.</Alert.Description>
			</Alert.Content>
			<Button size='sm' variant='primary' isPending={saving} onPress={() => void turnOn()}>
				Turn on
			</Button>
		</Alert>
	);
}

/** The switch and Save button both automation pages share. */
export function AutopostControls({ autopost }: { autopost: ReturnType<typeof useAutopost> }) {
	const { overview, draft, setDraft, dirty, saving, save } = autopost;
	const readOnly = !overview?.canEdit;
	if (!draft) return null;
	return (
		<div className='flex items-center gap-3'>
			<Switch isSelected={draft.enabled} isDisabled={readOnly} onChange={(enabled) => setDraft({ ...draft, enabled })} aria-label='Post clips after every stream'>
				<Switch.Content>
					<Switch.Control>
						<Switch.Thumb />
					</Switch.Control>
					<Label>{draft.enabled ? "On" : "Off"}</Label>
				</Switch.Content>
			</Switch>
			<Button variant='primary' isDisabled={!dirty || readOnly} isPending={saving} onPress={() => void save()}>
				Save
			</Button>
		</div>
	);
}

export function AutopostLoading({ error, onRetry }: { error: string | null; onRetry: () => void }) {
	if (error)
		return (
			<DashboardEditorLayout>
				<Alert status='danger'>
					<Alert.Indicator />
					<Alert.Content>
						<Alert.Title>{error}</Alert.Title>
						<Button size='sm' variant='secondary' onPress={onRetry}>
							Retry
						</Button>
					</Alert.Content>
				</Alert>
			</DashboardEditorLayout>
		);
	return (
		<DashboardEditorLayout>
			<Card>
				<Card.Header className='space-y-3'>
					<Skeleton className='h-8 w-64 rounded-lg' />
					<Skeleton className='h-4 w-80 rounded-lg' />
				</Card.Header>
				<Card.Content className='space-y-4'>
					<Skeleton className='h-24 rounded-xl' />
					<Skeleton className='h-24 rounded-xl' />
				</Card.Content>
			</Card>
		</DashboardEditorLayout>
	);
}

/** Posts waiting for review, posted and failed; limited to one platform on its page. */
export function PostsCard({ overview, ownerId, provider, onChanged }: { overview: Overview; ownerId: string; provider?: AutopostProvider; onChanged: () => void }) {
	const [approving, setApproving] = useState<ApprovalPost | null>(null);
	const [postTab, setPostTab] = useState<string | null>(null);
	const all = provider ? overview.posts.filter((post) => post.provider === provider) : overview.posts;
	const describeDestination = (id: AutopostProvider) => {
		const destination = overview.destinations.find((row) => row.provider === id);
		const account = overview.connections.find((connection) => destination && connection.id === (destination.connectionId ?? destination.runnerConnectionId))?.name;
		if (!destination || !account) return null;
		return id === "discord" && destination.targetName ? `${destination.targetName} on ${account}` : id === "youtube" ? `${account} on YouTube, ${destination.privacy === "public" ? "visible to everyone" : destination.privacy === "unlisted" ? "unlisted" : "private"}` : account;
	};
	const waiting = all.filter((post) => post.status === "awaiting_approval");
	const postTabs = [
		{ id: "review", label: "Needs review", posts: waiting, empty: "Nothing waiting for you." },
		{ id: "posted", label: "Posted", posts: all.filter((post) => post.status === "posted"), empty: "Nothing posted yet." },
		{ id: "other", label: "In progress and failed", posts: all.filter((post) => post.status !== "awaiting_approval" && post.status !== "posted"), empty: "Nothing in progress." },
	];
	return (
		<>
			{approving ? <AutopostApprovalModal ownerId={ownerId} post={approving} onClose={() => setApproving(null)} onDone={onChanged} /> : null}
			<Card>
				<Card.Header>
					<Card.Title>Posts</Card.Title>
					<Card.Description>
						{overview.runs[0] ? (
							<>
								Last stream ended <LocalizedDate value={overview.runs[0].streamEndedAt} showTime />.
							</>
						) : (
							"Clips appear here about half an hour after your next stream ends."
						)}
					</Card.Description>
				</Card.Header>
				<Card.Content>
					<Tabs selectedKey={postTab ?? postTabs.find((tab) => tab.posts.length)?.id ?? "posted"} onSelectionChange={(value) => setPostTab(String(value))}>
						<Tabs.ListContainer>
							<Tabs.List aria-label='Posts'>
								{postTabs.map((tab) => (
									<Tabs.Tab key={tab.id} id={tab.id} className='whitespace-nowrap'>
										{tab.label} ({tab.posts.length})
										<Tabs.Indicator />
									</Tabs.Tab>
								))}
							</Tabs.List>
						</Tabs.ListContainer>
						{postTabs.map((tab) => (
							<Tabs.Panel key={tab.id} id={tab.id} className='pt-4'>
								{tab.posts.length ? <PostTable label={tab.label} showPlatform={!provider} posts={tab.posts} canEdit={overview.canEdit} onApprove={tab.id === "review" ? (post) => setApproving({ ...post, destination: describeDestination(post.provider), connectionId: overview.destinations.find((row) => row.provider === post.provider)?.connectionId ?? null }) : undefined} ownerId={ownerId} onChanged={onChanged} /> : <p className='py-6 text-center text-sm text-muted'>{tab.empty}</p>}
							</Tabs.Panel>
						))}
					</Tabs>
				</Card.Content>
			</Card>
		</>
	);
}

function PostTable({ label, showPlatform, posts, ownerId, canEdit, onApprove, onChanged }: { label: string; showPlatform: boolean; posts: Post[]; ownerId: string; canEdit: boolean; onApprove?: (post: Omit<ApprovalPost, "destination" | "connectionId">) => void; onChanged: () => void }) {
	const [pending, setPending] = useState<string | null>(null);
	const act = async (post: Post, action: "dismiss" | "retry") => {
		setPending(post.id);
		const result = await updateAutopostPostsAction({ ownerId, ids: [post.id], action }).catch(() => null);
		setPending(null);
		if (!result?.success) notify({ title: "Could not update the post", description: result?.error ?? "Please try again.", color: "danger" });
		onChanged();
	};
	return (
		<Table variant='secondary' className='w-full'>
			<Table.ScrollContainer>
				<Table.Content aria-label={label} className='w-full table-fixed'>
					<Table.Header>
						<Table.Column id='clip' isRowHeader>
							Clip
						</Table.Column>
						<Table.Column id='platform' className={showPlatform ? "hidden w-40 xl:table-cell" : "hidden"}>
							Platform
						</Table.Column>
						<Table.Column id='status' className='hidden w-52 lg:table-cell'>
							Status
						</Table.Column>
						<Table.Column id='actions' className='hidden w-44 text-end lg:table-cell xl:w-72'>
							Actions
						</Table.Column>
					</Table.Header>
					<Table.Body>
						{posts.map((post) => {
							const platform = autopostPlatforms.find((entry) => entry.id === post.provider);
							const Icon = platform?.icon ?? IconBolt;
							const status = post.onHold ? { label: "On hold", color: "warning" as const } : (statusLabels[post.status] ?? statusLabels.queued);
							const error = post.onHold ? "Posting is off here. Turn it on within a day to send this post." : post.status === "failed" || post.status === "dismissed" || post.status === "queued" ? describeError(post.lastError) : null;
							const state = (
								<div className='space-y-1'>
									<Chip size='sm' color={status.color} variant='soft'>
										{status.label}
									</Chip>
									{post.postedAt ? (
										<p className='text-xs text-muted'>
											<LocalizedDate value={post.postedAt} showTime />
										</p>
									) : null}
									{error ? <p className={`text-xs ${post.status === "failed" ? "text-danger" : "text-muted"}`}>{error}</p> : null}
								</div>
							);
							const actions = (
								<>
									{canEdit && post.status === "awaiting_approval" && onApprove && post.provider ? (
										<Button size='sm' variant='primary' onPress={() => onApprove({ id: post.id, provider: post.provider as AutopostProvider, clipTitle: post.clipTitle, clipThumbnailUrl: post.clipThumbnailUrl, title: post.title, caption: post.caption })}>
											Review and post
										</Button>
									) : null}
									{post.externalUrl ? (
										<Button size='sm' variant='secondary' onPress={() => window.open(post.externalUrl!, "_blank", "noopener,noreferrer")}>
											<IconExternalLink className='size-4' aria-hidden />
											Open
										</Button>
									) : null}
									{canEdit && post.status === "failed" ? (
										<Button size='sm' variant='secondary' isPending={pending === post.id} onPress={() => void act(post, "retry")}>
											Try again
										</Button>
									) : null}
									{canEdit && (post.status === "awaiting_approval" || post.status === "queued") ? (
										<Button size='sm' variant='tertiary' isPending={pending === post.id} onPress={() => void act(post, "dismiss")}>
											{"Don't post"}
										</Button>
									) : null}
								</>
							);
							return (
								<Table.Row key={post.id} id={post.id} textValue={post.clipTitle}>
									<Table.Cell className='py-3 align-middle'>
										<div className='flex items-center gap-3'>
											{post.clipThumbnailUrl ? <img src={post.clipThumbnailUrl} alt='' className='aspect-video w-20 shrink-0 rounded-lg object-cover sm:w-24' /> : null}
											<div className='min-w-0'>
												<p className='break-words font-medium'>{post.clipTitle}</p>
												{post.clippers.length ? <p className='text-xs text-muted'>Clipped by {post.clippers.join(", ")}</p> : null}
												{showPlatform ? (
													<p className='mt-1 flex items-center gap-1 text-xs text-muted xl:hidden'>
														<Icon className='size-4' aria-hidden />
														{platform?.name}
													</p>
												) : null}
											</div>
										</div>
										<div className='mt-2 lg:hidden'>{state}</div>
										<div className='mt-3 flex flex-wrap gap-2 lg:hidden'>{actions}</div>
									</Table.Cell>
									<Table.Cell className={showPlatform ? "hidden py-3 align-middle xl:table-cell" : "hidden"}>
										<span className='flex items-center gap-2 text-sm'>
											<Icon className='size-4 shrink-0' aria-hidden />
											{platform?.name}
										</span>
									</Table.Cell>
									<Table.Cell className='hidden py-3 align-middle lg:table-cell'>{state}</Table.Cell>
									<Table.Cell className='hidden py-3 align-middle lg:table-cell'>
										<div className='flex flex-wrap justify-end gap-2'>{actions}</div>
									</Table.Cell>
								</Table.Row>
							);
						})}
					</Table.Body>
				</Table.Content>
			</Table.ScrollContainer>
		</Table>
	);
}
