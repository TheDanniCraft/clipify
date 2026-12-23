"use client";
import { useEffect, useState } from "react";
import NextLink from "next/link";
import { Alert, Card, Chip, Description, Input, Label, Link, NumberField, Switch, TextField } from "@heroui/react";
import { IconBolt, IconChevronRight } from "@tabler/icons-react";
import type { AuthenticatedUser } from "@types";
import { listClipLayouts } from "@actions/clipLayoutLibrary";
import DashboardEditorLayout from "@components/dashboardEditorLayout";
import UpgradeModal from "@components/upgradeModal";
import { listedAutopostPlatforms } from "./autopostPlatforms";
import { AutopostControls, AutopostLoading, AutopostStatusAlert, PostsCard, SelectField, destinationStatus, useAutopost } from "./autopostShared";

export default function AutopostEditor({ user }: { user: AuthenticatedUser }) {
	const ownerId = user.id;
	const autopost = useAutopost(ownerId);
	const { overview, draft, loadError, load, updateSettings } = autopost;
	const [upgrade, setUpgrade] = useState(false);
	const [layouts, setLayouts] = useState<{ id: string; name: string }[]>([]);
	const [defaultLayout, setDefaultLayout] = useState<string>();
	const [blockedWords, setBlockedWords] = useState<string | null>(null);
	useEffect(() => {
		void listClipLayouts(ownerId)
			.then((result) => {
				if (!result.ok) return;
				setLayouts(result.templates.map((template) => ({ id: template.id, name: template.name })));
				setDefaultLayout(result.templates.find((template) => template.id === result.defaults.mobile)?.name);
			})
			.catch(() => undefined);
	}, [ownerId]);
	if (!overview || !draft) return <AutopostLoading error={loadError} onRetry={() => void load()} />;

	const pro = overview.proAccess;
	const settings = draft.settings;
	const platforms = listedAutopostPlatforms((id) => overview.available[id]);
	return (
		<DashboardEditorLayout>
			<UpgradeModal user={user} isOpen={upgrade} onOpenChange={setUpgrade} feature='autopost' />
			<Card>
				<Card.Header className='flex flex-row flex-wrap items-center justify-between gap-4 sm:flex-nowrap'>
					<div className='flex min-w-0 items-center gap-3'>
						<IconBolt className='size-6 shrink-0' aria-hidden />
						<div className='min-w-0'>
							<Card.Title>Post your best clips after every stream</Card.Title>
							<Card.Description>When your stream ends, Clipify picks the best clips your viewers made and posts them where you choose.</Card.Description>
						</div>
					</div>
					<AutopostControls autopost={autopost} />
				</Card.Header>
				<Card.Content className='space-y-8'>
					<AutopostStatusAlert autopost={autopost} />
					{draft.enabled && !overview.destinations.length ? (
						<Alert status='warning'>
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Title>Add at least one place to post to.</Alert.Title>
							</Alert.Content>
						</Alert>
					) : null}
					<section aria-labelledby='autopost-destinations' className='space-y-3'>
						<h2 id='autopost-destinations' className='text-lg font-semibold'>
							Where to post
						</h2>
						{!pro ? <p className='text-sm text-muted'>On the free plan Clipify posts your best clip of each stream to one place in 30 fps, with a small Clipify mark.</p> : null}
						<ul className='divide-y divide-default overflow-hidden rounded-xl border border-default'>
							{platforms.map((platform) => {
								const destination = overview.destinations.find((row) => row.provider === platform.id);
								const account = overview.connections.find((connection) => (destination ? connection.id === (destination.connectionId ?? destination.runnerConnectionId) : connection.provider === platform.id));
								const status = destination ? destinationStatus(destination, overview.automation.enabled) : null;
								if (platform.comingSoon)
									return (
										<li key={platform.id} className='flex items-center gap-3 p-4 text-muted'>
											<platform.icon className='size-5 shrink-0' aria-hidden />
											<span className='min-w-0 flex-1 font-medium'>{platform.name}</span>
											<Chip size='sm' variant='soft'>
												Coming soon
											</Chip>
										</li>
									);
								return (
									<li key={platform.id}>
										<NextLink href={`/dashboard/automations/${platform.id}`} className='flex items-center gap-3 p-4 outline-none hover:bg-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus'>
											<platform.icon className='size-5 shrink-0' aria-hidden />
											<span className='min-w-0 flex-1'>
												<span className='block font-medium'>{platform.name}</span>
												<span className='block truncate text-sm text-muted'>{account ? (destination ? `${destination.targetName ? `${destination.targetName} on ` : ""}${account.name}` : `${account.name} is connected. Choose how to post to finish.`) : platform.hint}</span>
											</span>
											<Chip size='sm' color={status?.color ?? (account ? "warning" : "default")} variant='soft'>
												{status?.label ?? (account ? "Finish setup" : "Set up")}
											</Chip>
											<IconChevronRight className='size-4 shrink-0 text-muted' aria-hidden />
										</NextLink>
									</li>
								);
							})}
						</ul>
					</section>
					<section aria-labelledby='autopost-rules'>
						<fieldset disabled={!overview.canEdit} className='min-w-0 space-y-4'>
							<h2 id='autopost-rules' className='text-lg font-semibold'>
								Which clips
							</h2>
							<div className='grid gap-4 sm:grid-cols-3'>
								<NumberField variant='secondary' value={pro ? settings.maxClipsPerStream : 1} minValue={1} maxValue={10} isDisabled={!pro} onChange={(value) => updateSettings({ maxClipsPerStream: Number.isFinite(value) ? value : 1 })}>
									<Label>Clips per stream</Label>
									<NumberField.Group>
										<NumberField.DecrementButton />
										<NumberField.Input />
										<NumberField.IncrementButton />
									</NumberField.Group>
									{!pro ? (
										<Description>
											<Link className='cursor-pointer text-sm' onPress={() => setUpgrade(true)}>
												Post up to 10 with Pro
											</Link>
										</Description>
									) : null}
								</NumberField>
								<NumberField variant='secondary' value={settings.minViews} minValue={0} maxValue={10_000_000} onChange={(value) => updateSettings({ minViews: Number.isFinite(value) ? value : 0 })}>
									<Label>Minimum views</Label>
									<NumberField.Group>
										<NumberField.DecrementButton />
										<NumberField.Input />
										<NumberField.IncrementButton />
									</NumberField.Group>
								</NumberField>
								<NumberField variant='secondary' value={settings.maxDuration} minValue={10} maxValue={180} onChange={(value) => updateSettings({ maxDuration: Number.isFinite(value) ? value : 60 })}>
									<Label>Longest clip (seconds)</Label>
									<NumberField.Group>
										<NumberField.DecrementButton />
										<NumberField.Input />
										<NumberField.IncrementButton />
									</NumberField.Group>
								</NumberField>
							</div>
							<TextField variant='secondary'>
								<Label>Skip clips whose title contains</Label>
								<Input
									value={blockedWords ?? settings.blockedWords.join(", ")}
									placeholder='spoiler, giveaway'
									onChange={(event) => {
										setBlockedWords(event.target.value);
										updateSettings({
											blockedWords: event.target.value
												.split(",")
												.map((word) => word.trim())
												.filter(Boolean)
												.map((word) => word.slice(0, 50))
												.slice(0, 100),
										});
									}}
								/>
								<Description>Separate words or phrases with commas.</Description>
							</TextField>
							<Switch isSelected={settings.skipMusicCategories} onChange={(skipMusicCategories) => updateSettings({ skipMusicCategories })}>
								<Switch.Content>
									<Switch.Control>
										<Switch.Thumb />
									</Switch.Control>
									<Label>Skip clips from music streams</Label>
								</Switch.Content>
								<Description>Music clips are often muted or claimed on other platforms.</Description>
							</Switch>
							<SelectField label='Clip layout' value={settings.layoutId ?? "default"} onChange={(value) => updateSettings({ layoutId: value === "default" ? null : value })} options={[{ id: "default", label: defaultLayout ? `Your default (${defaultLayout})` : "Clipify default" }, ...layouts.map((layout) => ({ id: layout.id, label: layout.name }))]} description='Edit layouts under Clip layouts.' />
						</fieldset>
					</section>
				</Card.Content>
			</Card>
			<PostsCard overview={overview} ownerId={ownerId} onChanged={() => void load()} />
		</DashboardEditorLayout>
	);
}
