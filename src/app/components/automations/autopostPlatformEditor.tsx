"use client";
import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Button, Card, Chip, Description, Dropdown, Input, Label, Link, Switch, TextArea, TextField } from "@heroui/react";
import { IconChevronDown, IconServer, IconUser } from "@tabler/icons-react";
import type { AuthenticatedUser } from "@types";
import { disconnectAutopostConnectionAction, listAutopostDiscordChannelsAction, removeAutopostDestinationAction, saveAutopostDestinationAction } from "@actions/automations";
import { DEFAULT_DISCORD_COLOR, allowedAutopostModes, autopostTextLimits, autopostVariables, buildAutopostText, youtubeCategories, type DiscordRole, type AutopostMode, type AutopostProvider, type AutopostTemplates, type AutopostTextValues } from "@lib/autopost";
import { trackProductEvent } from "@lib/analytics";
import { notify } from "@lib/toast";
import ConfirmModal from "@components/confirmModal";
import DashboardEditorLayout from "@components/dashboardEditorLayout";
import ThemeColorInput from "@components/theme/ThemeColorInput";
import UpgradeModal from "@components/upgradeModal";
import AutopostPreview from "./autopostPreview";
import DiscordCaptionField from "./discordCaptionField";
import { autopostPlatforms, type AutopostPlatform } from "./autopostPlatforms";
import { AutopostControls, AutopostLoading, AutopostStatusAlert, PostsCard, SelectField, destinationStatus, useAutopost, type Destination, type Overview } from "./autopostShared";

const modeLabels: Record<AutopostMode, string> = { automatic: "Post automatically", approve: "Approve each post" };

export default function AutopostPlatformEditor({ user, provider }: { user: AuthenticatedUser; provider: AutopostProvider }) {
	const ownerId = user.id;
	const platform = autopostPlatforms.find((entry) => entry.id === provider)!;
	const autopost = useAutopost(ownerId);
	const { overview, draft, loadError, load, updateSettings, connect } = autopost;
	const [upgrade, setUpgrade] = useState(false);
	const [roles, setRoles] = useState<DiscordRole[]>([]);
	if (!overview || !draft) return <AutopostLoading error={loadError} onRetry={() => void load()} />;

	const destination = overview.destinations.find((row) => row.provider === provider);
	const templates = draft.settings.templates;
	const example = overview.posts[0];
	const values: AutopostTextValues = { title: example?.clipTitle ?? "Unbelievable clutch", clipper: example?.clippers[0] ?? "viewer_one", channel: user.username, views: 1280, link: `https://clips.twitch.tv/${example?.clipId ?? "UnbelievableClutch"}` };
	const changeTemplate = <P extends AutopostProvider>(id: P, patch: Partial<AutopostTemplates[P]>) => updateSettings({ templates: { ...templates, [id]: { ...templates[id], ...patch } } });
	const role = provider === "discord" ? roles.find((entry) => entry.id === templates.discord.roleId) : undefined;
	return (
		<DashboardEditorLayout>
			<UpgradeModal user={user} isOpen={upgrade} onOpenChange={setUpgrade} feature='autopost' />
			<Card>
				<Card.Header className='flex flex-row flex-wrap items-center justify-between gap-4 sm:flex-nowrap'>
					<div className='flex min-w-0 items-center gap-3'>
						<platform.icon className='size-6 shrink-0' aria-hidden />
						<div className='min-w-0'>
							<div className='flex flex-wrap items-center gap-2'>
								<Card.Title>{platform.name}</Card.Title>
								{destination ? (
									<Chip size='sm' color={destinationStatus(destination, overview.automation.enabled).color} variant='soft'>
										{destinationStatus(destination, overview.automation.enabled).label}
									</Chip>
								) : null}
							</div>
							<Card.Description>{platform.hint}</Card.Description>
						</div>
					</div>
					<AutopostControls autopost={autopost} />
				</Card.Header>
				<Card.Content className='space-y-8'>
					<AutopostStatusAlert autopost={autopost} />
					<DestinationSettings
						key={`${destination?.id ?? "new"}:${overview.connections.length}`}
						provider={platform}
						ownerId={ownerId}
						overview={overview}
						destination={destination}
						locked={!overview.proAccess && (destination?.enabled ? destination.needsPro : overview.destinations.some((row) => row.provider !== provider && row.enabled))}
						onUpgrade={() => {
							trackProductEvent("paywall_impression", { feature: "autopost", trigger: provider });
							setUpgrade(true);
						}}
						onConnect={() => void connect(provider)}
						onChanged={() => void load()}
						onRoles={setRoles}
					/>
					<section aria-labelledby='autopost-template'>
						<fieldset disabled={!overview.canEdit} className='min-w-0 space-y-4'>
							<h2 id='autopost-template' className='text-lg font-semibold'>
								What your posts look like
							</h2>
							<div className='grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]'>
								<div className='min-w-0 space-y-4'>
									<TemplateFields platform={platform} template={templates[provider]} roles={roles} onChange={(patch) => changeTemplate(provider, patch)} />
									{provider === "youtube" ? (
										<>
											<SelectField label='Category' value={templates.youtube.category} onChange={(category) => changeTemplate("youtube", { category })} options={[...youtubeCategories]} />
											<OptionSwitch label='Notify your subscribers' description='Off by default, so several clips do not flood them.' isSelected={templates.youtube.notifySubscribers} onChange={(notifySubscribers) => changeTemplate("youtube", { notifySubscribers })} />
											<OptionSwitch label='Made for kids' description='Turn this on only if your channel is made for children. YouTube then limits comments and other features.' isSelected={templates.youtube.madeForKids} onChange={(madeForKids) => changeTemplate("youtube", { madeForKids })} />
										</>
									) : null}
									{provider === "discord" ? (
										<>
											<SelectField
												label='Video format'
												value={templates.discord.format}
												onChange={(format) => changeTemplate("discord", { format })}
												options={[
													{ id: "desktop", label: "Landscape (16:9)" },
													{ id: "mobile", label: "Vertical (9:16)" },
												]}
												description='Uses the matching version of your clip layout.'
											/>
											<div className='grid gap-4 sm:grid-cols-2'>
												<TextField variant='secondary'>
													<Label>Button text</Label>
													<Input value={templates.discord.buttonLabel} maxLength={80} placeholder='Watch on Twitch' onChange={(event) => changeTemplate("discord", { buttonLabel: event.target.value })} />
												</TextField>
												<ThemeColorInput label='Accent color' value={templates.discord.color} defaultValue={DEFAULT_DISCORD_COLOR} onChange={(color) => changeTemplate("discord", { color })} />
											</div>
											<Switch isSelected={templates.discord.moreClips && overview.creatorPageEnabled} isDisabled={!overview.creatorPageEnabled} onChange={(moreClips) => changeTemplate("discord", { moreClips })}>
												<Switch.Content>
													<Switch.Control>
														<Switch.Thumb />
													</Switch.Control>
													<Label>Show a &quot;More clips&quot; button</Label>
												</Switch.Content>
												<Description>{overview.creatorPageEnabled ? "Opens your Clipify page with all your clips." : "Turn on your creator page in Settings to use this button."}</Description>
											</Switch>
											{roles.length || templates.discord.roleId ? (
												<SelectField label='Ping a role' value={templates.discord.roleId ?? "none"} onChange={(value) => changeTemplate("discord", { roleId: value === "none" ? null : value })} options={[{ id: "none", label: "No ping" }, ...(templates.discord.roleId && !role ? [{ id: templates.discord.roleId, label: "Unavailable role" }] : []), ...roles.map((entry) => ({ id: entry.id, label: `@${entry.name}` }))]} description='Pinged once per stream, with your best clip.' />
											) : overview.connections.some((connection) => connection.provider === "discord") ? (
												<p className='text-sm text-muted'>To ping a role, allow everyone to mention it in your Discord server settings.</p>
											) : null}
										</>
									) : null}
								</div>
								<AutopostPreview provider={provider} text={buildAutopostText(provider, templates[provider], values)} thumbnailUrl={example?.clipThumbnailUrl ?? null} channel={user.username} discord={{ ...templates.discord, moreClips: templates.discord.moreClips && overview.creatorPageEnabled, roles }} />
							</div>
						</fieldset>
					</section>
				</Card.Content>
			</Card>
			<PostsCard overview={overview} ownerId={ownerId} provider={provider} onChanged={() => void load()} />
		</DashboardEditorLayout>
	);
}

function OptionSwitch({ label, description, isSelected, onChange }: { label: string; description: string; isSelected: boolean; onChange: (value: boolean) => void }) {
	return (
		<Switch isSelected={isSelected} onChange={onChange}>
			<Switch.Content>
				<Switch.Control>
					<Switch.Thumb />
				</Switch.Control>
				<Label>{label}</Label>
			</Switch.Content>
			<Description>{description}</Description>
		</Switch>
	);
}

type TextTemplate = { title: string; caption: string; hashtags: string[] };
function TemplateFields({ platform, template, roles, onChange }: { platform: AutopostPlatform; template: TextTemplate; roles: DiscordRole[]; onChange: (patch: Partial<TextTemplate>) => void }) {
	const titleRef = useRef<HTMLInputElement>(null);
	const captionRef = useRef<HTMLTextAreaElement>(null);
	const editorRef = useRef<Editor>(null);
	const lastField = useRef<"title" | "caption">("caption");
	const [hashtags, setHashtags] = useState(() => template.hashtags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" "));
	const insert = (id: string) => {
		const field = lastField.current;
		if (field === "caption" && editorRef.current)
			return void editorRef.current
				.chain()
				.focus()
				.insertContent({ type: "text", text: `{${id}}` })
				.run();
		const element = field === "title" ? titleRef.current : captionRef.current;
		const value = template[field];
		const start = element?.selectionStart ?? value.length;
		const end = element?.selectionEnd ?? start;
		const next = `${value.slice(0, start)}{${id}}${value.slice(end)}`.slice(0, 1000);
		onChange({ [field]: next });
		requestAnimationFrame(() => {
			element?.focus();
			element?.setSelectionRange(start + id.length + 2, start + id.length + 2);
		});
	};
	return (
		<>
			<TextField variant='secondary'>
				<Label>{autopostTextLimits[platform.id].title ? "Title" : "First line"}</Label>
				<Input ref={titleRef} value={template.title} maxLength={1000} onFocus={() => (lastField.current = "title")} onChange={(event) => onChange({ title: event.target.value })} />
				{autopostTextLimits[platform.id].title ? null : <Description>{`${platform.account} has no separate title, so this starts the caption.`}</Description>}
			</TextField>
			{platform.id === "discord" ? (
				<DiscordCaptionField value={template.caption} roles={roles} maxLength={1000} editorRef={editorRef} onFocus={() => (lastField.current = "caption")} onChange={(caption) => onChange({ caption })} />
			) : (
				<TextField variant='secondary'>
					<Label>Caption</Label>
					<TextArea ref={captionRef} rows={4} value={template.caption} maxLength={1000} onFocus={() => (lastField.current = "caption")} onChange={(event) => onChange({ caption: event.target.value })} />
				</TextField>
			)}
			<div role='group' aria-label='Insert clip details' className='flex flex-wrap items-center gap-2'>
				<span className='text-sm text-muted'>Insert</span>
				{autopostVariables.map((variable) => (
					<Button key={variable.id} size='sm' variant='tertiary' onPress={() => insert(variable.id)}>
						{variable.label}
					</Button>
				))}
			</div>
			<TextField variant='secondary'>
				<Label>Hashtags</Label>
				<Input
					value={hashtags}
					placeholder='#twitch #clips'
					onChange={(event) => {
						setHashtags(event.target.value);
						onChange({
							hashtags: event.target.value
								.split(/[\s,]+/)
								.map((tag) => tag.replace(/^#/, ""))
								.filter((tag) => /^[\p{L}\p{N}_]{1,40}$/u.test(tag))
								.slice(0, 10),
						});
					}}
				/>
				<Description>Up to 10, separated by spaces.</Description>
			</TextField>
		</>
	);
}

function DestinationSettings({ provider, ownerId, overview, destination, locked, onUpgrade, onConnect, onChanged, onRoles }: { provider: AutopostPlatform; ownerId: string; overview: Overview; destination?: Destination; locked: boolean; onUpgrade: () => void; onConnect: () => void; onChanged: () => void; onRoles: (roles: DiscordRole[]) => void }) {
	const accounts = overview.connections.filter((connection) => connection.provider === provider.id);
	const [chosenConnectionId, setConnectionId] = useState<string | null>(destination?.connectionId ?? destination?.runnerConnectionId ?? null);
	const connectionId = chosenConnectionId && accounts.some((account) => account.id === chosenConnectionId) ? chosenConnectionId : (accounts[0]?.id ?? null);
	const [mode, setMode] = useState<AutopostMode>((destination?.mode as AutopostMode) ?? "approve");
	const [privacy, setPrivacy] = useState(destination?.privacy ?? "private");
	const [target, setTarget] = useState<string | null>(destination?.target ?? null);
	const [channels, setChannels] = useState<{ id: string; name: string; postable: boolean }[] | null>(null);
	const [channelRequest, setChannelRequest] = useState(0);
	const [confirming, setConfirming] = useState<"remove" | "disconnect" | null>(null);
	const readOnly = !overview.canEdit;
	const [channelError, setChannelError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	useEffect(() => {
		let current = true;
		if (provider.id !== "discord" || !connectionId) return;
		void listAutopostDiscordChannelsAction({ ownerId, id: connectionId })
			.catch(() => null)
			.then((result) => {
				if (!current) return;
				if (result?.success) {
					setChannels(result.channels);
					onRoles(result.roles);
					setChannelError(null);
				} else setChannelError(result?.error ?? "The channels could not be loaded.");
			});
		return () => {
			current = false;
		};
	}, [provider.id, connectionId, ownerId, onRoles, channelRequest]);

	/** Resolves to false when nothing was saved, so the field can show the saved value again. */
	const save = async (patch: { connectionId?: string; mode?: AutopostMode; privacy?: string; target?: string | null; enabled?: boolean } = {}) => {
		if (!connectionId) return false;
		const enabled = patch.enabled ?? destination?.enabled ?? true;
		if (locked && enabled) {
			onUpgrade();
			return false;
		}
		setPending(true);
		const result = await saveAutopostDestinationAction({ ownerId, provider: provider.id, connectionId: patch.connectionId ?? connectionId, mode: patch.mode ?? mode, privacy: patch.privacy ?? privacy, target: provider.id === "discord" ? (patch.target ?? target) : null, enabled }).catch(() => null);
		setPending(false);
		if (!result?.success) {
			if (result?.code === "PRO_REQUIRED") onUpgrade();
			else notify({ title: `${provider.name} not saved`, description: result?.error ?? "Please try again.", color: "danger" });
			return false;
		}
		notify({ title: patch.enabled === false ? `${provider.name} paused` : `${provider.name} saved`, color: "success" });
		onChanged();
		return true;
	};
	const remove = async () => {
		if (!destination) return;
		setPending(true);
		const result = await removeAutopostDestinationAction({ ownerId, id: destination.id }).catch(() => null);
		setPending(false);
		setConfirming(null);
		if (!result?.success) {
			notify({ title: "Not removed", description: result?.error ?? "Please try again.", color: "danger" });
			return;
		}
		notify({ title: `Clipify no longer posts to ${provider.name}`, color: "success" });
		onChanged();
	};
	const disconnect = async () => {
		if (!connectionId || provider.id === "youtube") return;
		setPending(true);
		const result = await disconnectAutopostConnectionAction({ ownerId, id: connectionId }).catch(() => null);
		setPending(false);
		setConfirming(null);
		if (!result?.success) {
			notify({ title: "Not disconnected", description: result?.error ?? "Please try again.", color: "danger" });
			return;
		}
		notify({ title: `${provider.account} disconnected`, color: "success" });
		setConnectionId(null);
		onChanged();
	};

	const chosenChannel = channels?.find((channel) => channel.id === target);
	const channelMissing = Boolean(target && channels && !chosenChannel);
	const channelOptions = [...(channelMissing || (target && !channels) ? [{ id: target!, label: destination?.targetName ? `${destination.targetName}${channelMissing ? " (not found)" : ""}` : "Unknown channel" }] : []), ...(channels ?? []).map((channel) => ({ id: channel.id, label: channel.postable ? `#${channel.name}` : `#${channel.name} (no permission)` }))];
	const accountName = accounts.find((account) => account.id === connectionId)?.name ?? provider.account;
	return (
		<section aria-labelledby='autopost-destination' className='space-y-3'>
			<ConfirmModal
				isOpen={confirming !== null}
				isPending={pending}
				onOpenChange={(open) => {
					if (!open) setConfirming(null);
				}}
				title={confirming === "disconnect" ? `Disconnect ${accountName}?` : `Stop posting to ${provider.name}?`}
				description={`${confirming === "disconnect" ? "Clipify forgets this account. " : ""}Posts that are waiting are not sent, and the list of past posts here is removed. Videos that are already up stay there.${confirming === "disconnect" && provider.id === "discord" ? " The Clipify bot stays in your server until you remove it in Discord." : ""}`}
				confirmLabel={confirming === "disconnect" ? "Disconnect" : "Stop posting"}
				onConfirm={() => (confirming === "disconnect" ? disconnect() : remove())}
			/>
			<h2 id='autopost-destination' className='text-lg font-semibold'>
				Where to post
			</h2>
			{!accounts.length ? (
				provider.id === "discord" ? (
					<AddToDiscord accountUrl={overview.discordUserInstallUrl} onAddToServer={locked ? onUpgrade : onConnect} />
				) : (
					<Button variant='secondary' isDisabled={readOnly} onPress={locked ? onUpgrade : onConnect}>
						{`Connect ${provider.account}`}
					</Button>
				)
			) : (
				<fieldset disabled={readOnly} className='min-w-0 space-y-4'>
					<div className='grid gap-4 sm:grid-cols-2'>
						{accounts.length > 1 ? (
							<SelectField
								label={provider.id === "discord" ? "Server" : "Account"}
								value={connectionId}
								onChange={(value) => {
									if (value === connectionId) return;
									const previous = connectionId;
									setConnectionId(value);
									if (provider.id === "discord") {
										// Channels belong to one server, so the next choice of a channel saves both.
										setTarget(null);
										setChannels(null);
									} else if (destination) void save({ connectionId: value }).then((saved) => saved || setConnectionId(previous));
								}}
								options={accounts.map((account) => ({ id: account.id, label: account.name }))}
							/>
						) : (
							<p className='text-sm sm:col-span-2'>
								{provider.id === "discord" ? "Server" : "Account"}: <span className='font-medium'>{accounts[0].name}</span>
							</p>
						)}
						{provider.id === "discord" ? (
							channelError ? (
								<div className='space-y-2'>
									<p className='text-sm text-danger' role='alert'>
										{channelError}
									</p>
									<Button
										size='sm'
										variant='secondary'
										onPress={() => {
											setChannelError(null);
											setChannelRequest((value) => value + 1);
										}}
									>
										Retry
									</Button>
								</div>
							) : (
								<SelectField
									label='Channel'
									value={target}
									isDisabled={!channels}
									options={channelOptions}
									description={channelMissing ? "Clipify can no longer see this channel. Choose another one." : chosenChannel && !chosenChannel.postable ? "Clipify may not post here. Allow its role to view the channel, send messages, embed links and attach files." : undefined}
									onChange={(value) => {
										const previous = target;
										setTarget(value);
										if (destination) void save({ target: value }).then((saved) => saved || setTarget(previous));
									}}
								/>
							)
						) : null}
						<SelectField
							label='How to post'
							value={mode}
							isDisabled={allowedAutopostModes(provider.id).length === 1}
							options={allowedAutopostModes(provider.id).map((id) => ({ id, label: modeLabels[id] }))}
							onChange={(value) => {
								const previous = mode;
								setMode(value);
								if (destination) void save({ mode: value }).then((saved) => saved || setMode(previous));
							}}
							description={provider.id === "tiktok" ? "TikTok asks you to check every post before it goes up." : undefined}
						/>
						{provider.id === "youtube" ? (
							<SelectField
								label='Visibility'
								value={privacy}
								options={[
									{ id: "public", label: "Public" },
									{ id: "unlisted", label: "Unlisted" },
									{ id: "private", label: "Private" },
								]}
								onChange={(value) => {
									const previous = privacy;
									setPrivacy(value);
									if (destination) void save({ privacy: value }).then((saved) => saved || setPrivacy(previous));
								}}
							/>
						) : null}
					</div>
					<div className='flex flex-wrap gap-2'>
						{destination ? (
							<>
								<Button size='sm' variant='secondary' isPending={pending} onPress={() => void save({ enabled: !destination.enabled })}>
									{destination.enabled ? "Pause" : "Resume"}
								</Button>
								<Button size='sm' variant='tertiary' isPending={pending} onPress={() => setConfirming("remove")}>
									Stop posting here
								</Button>
							</>
						) : (
							<Button size='sm' variant='primary' isPending={pending} isDisabled={provider.id === "discord" && !target} onPress={() => void save()}>
								{locked ? "Unlock with Pro" : "Post here"}
							</Button>
						)}
						{provider.id === "discord" ? <AddToDiscord size='sm' accountUrl={overview.discordUserInstallUrl} onAddToServer={locked ? onUpgrade : onConnect} /> : null}
						{provider.id !== "youtube" ? (
							<Button size='sm' variant='tertiary' isPending={pending} onPress={() => setConfirming("disconnect")}>
								Disconnect
							</Button>
						) : null}
					</div>
					{provider.id === "youtube" ? (
						<p className='text-sm text-muted'>
							You can disconnect your Google account under <Link href='/dashboard/settings?tab=connections'>Connections</Link>.
						</p>
					) : null}
				</fieldset>
			)}
		</section>
	);
}

/** One entry point for both places Discord can add an app to. */
function AddToDiscord({ accountUrl, onAddToServer, size = "md" }: { accountUrl: string | null; onAddToServer: () => void; size?: "sm" | "md" }) {
	return (
		<Dropdown>
			<Dropdown.Trigger className={`button button--${size} button--secondary inline-flex items-center justify-center gap-2`}>
				Add to Discord
				<IconChevronDown className='size-4' aria-hidden />
			</Dropdown.Trigger>
			<Dropdown.Popover className='w-80 max-w-[calc(100vw-2rem)]'>
				<Dropdown.Menu aria-label='Add Clipify to Discord'>
					<Dropdown.Item id='server' textValue='A server' onAction={onAddToServer}>
						<IconServer className='size-5 shrink-0' aria-hidden />
						<div className='flex flex-col'>
							<Label>A server</Label>
							<Description>Post your best clips in a channel</Description>
						</div>
					</Dropdown.Item>
					{accountUrl ? (
						<Dropdown.Item id='account' textValue='Your account' href={accountUrl} target='_blank' rel='noopener noreferrer'>
							<IconUser className='size-5 shrink-0' aria-hidden />
							<div className='flex flex-col'>
								<Label>Your account</Label>
								<Description>Use /clips in any chat</Description>
							</div>
						</Dropdown.Item>
					) : null}
				</Dropdown.Menu>
			</Dropdown.Popover>
		</Dropdown>
	);
}
