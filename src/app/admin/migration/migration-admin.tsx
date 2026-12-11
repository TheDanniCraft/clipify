"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Button, Card, Chip, Description, Input, Label, ListBox, Modal, NumberField, Select, Separator, Spinner, Switch, Table, TextArea, TextField } from "@heroui/react";
import { IconAlertTriangle, IconDeviceFloppy, IconRefresh } from "@tabler/icons-react";
import LocalizedDate from "@components/localizedDate";
import ReauthenticationModal from "@components/reauthenticationModal";
import { notify as addToast } from "@lib/toast";
import { CUTOFF_CONFIRMATION } from "@lib/billingMigration";
import { getMigrationAdminOverview, previewForcedCutoff, saveMigrationSettings, startForcedCutoff, type MigrationAdminOverview, type MigrationSettingsInput } from "@actions/billingMigrationAdmin";
import DateTimeField from "./date-time-field";

const STATE_LABELS: Record<string, string> = {
	checkout_created: "Checkout open",
	checkout_completed: "Checkout done",
	creem_active: "Creem active",
	stripe_cancel_scheduled: "Stripe set to cancel",
	complete: "Complete",
	failed: "Failed",
	abandoned: "Abandoned",
	stripe_ended_unmigrated: "Ended without moving",
};
const PHASES = [
	{ id: "closed", label: "Closed (dark launch for allowlist only)" },
	{ id: "open", label: "Open" },
	{ id: "cutoff_scheduled", label: "Cutoff scheduled" },
	{ id: "cutoff_done", label: "Cutoff done" },
] as const;

function draftFrom(overview: MigrationAdminOverview): MigrationSettingsInput {
	const s = overview.settings;
	return { phase: s.phase, opensAt: s.opensAt, cutoffAt: s.cutoffAt, bonusDaysMonthly: s.bonusDaysMonthly, bonusDaysYearly: s.bonusDaysYearly, reminderOffsetsDays: s.reminderOffsetsDays, lateMigrationAllowed: s.lateMigrationAllowed, creemRolloutPercent: s.creemRolloutPercent, creemAllowlistUserIds: s.creemAllowlistUserIds };
}

const STATE_HELP: Record<string, string> = {
	checkout_created: "Opened the Creem checkout but hasn't finished it.",
	checkout_completed: "Finished checkout, waiting for the Creem subscription.",
	creem_active: "Creem subscription runs, Stripe isn't set to cancel yet.",
	stripe_cancel_scheduled: "Moved. Stripe ends at the paid period end.",
	complete: "Stripe has ended. Fully on Creem.",
	failed: "Needs a look. See recent problems.",
	abandoned: "Checkout expired without a card.",
	stripe_ended_unmigrated: "Stripe ended before the subscriber moved.",
};
const PHASE_CHIP: Record<MigrationSettingsInput["phase"], { label: string; color: "default" | "success" | "warning" | "accent" }> = {
	closed: { label: "Closed", color: "default" },
	open: { label: "Open", color: "success" },
	cutoff_scheduled: { label: "Cutoff scheduled", color: "warning" },
	cutoff_done: { label: "Cutoff done", color: "accent" },
};

function Stat({ label, value, tone = "default" }: { label: string; value: number | string; tone?: "default" | "warning" | "danger" | "success" }) {
	return (
		<div className='rounded-lg border border-border p-3'>
			<p className='text-xs text-muted'>{label}</p>
			<p className={`text-xl font-semibold tabular-nums ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : ""}`}>{value}</p>
		</div>
	);
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
	return (
		<section className='grid gap-5 lg:grid-cols-[16rem_1fr]'>
			<div>
				<h3 className='font-semibold'>{title}</h3>
				<p className='text-sm text-muted'>{description}</p>
			</div>
			<div className='grid gap-5 md:grid-cols-2'>{children}</div>
		</section>
	);
}

export default function MigrationAdmin() {
	const [overview, setOverview] = useState<MigrationAdminOverview | null>(null);
	const [loadError, setLoadError] = useState(false);
	const [draft, setDraft] = useState<MigrationSettingsInput | null>(null);
	const [offsetsText, setOffsetsText] = useState("");
	const [allowlistText, setAllowlistText] = useState("");
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
	const [saving, setSaving] = useState(false);
	const [cutoffOpen, setCutoffOpen] = useState(false);
	const [cutoffCount, setCutoffCount] = useState<number | null>(null);
	const [confirmation, setConfirmation] = useState("");
	const [cutoffPending, setCutoffPending] = useState(false);
	const [cutoffError, setCutoffError] = useState<string | null>(null);
	const [reauth, setReauth] = useState(false);

	const load = useCallback(async () => {
		setLoadError(false);
		try {
			const next = await getMigrationAdminOverview();
			setOverview(next);
			const nextDraft = draftFrom(next);
			setDraft(nextDraft);
			setOffsetsText(nextDraft.reminderOffsetsDays.join(", "));
			setAllowlistText(nextDraft.creemAllowlistUserIds.join("\n"));
		} catch {
			setLoadError(true);
		}
	}, []);

	useEffect(() => {
		void Promise.resolve().then(load);
	}, [load]);

	async function save() {
		if (!draft) return;
		const offsets = offsetsText
			.split(/[\s,]+/)
			.filter(Boolean)
			.map(Number);
		if (offsets.some((value) => !Number.isInteger(value) || value < 1)) {
			setFieldErrors({ reminderOffsetsDays: "Use whole numbers of days, separated by commas." });
			return;
		}
		setSaving(true);
		setFieldErrors({});
		try {
			const result = await saveMigrationSettings({ ...draft, reminderOffsetsDays: offsets, creemAllowlistUserIds: allowlistText.split(/[\s,]+/).filter(Boolean) });
			if (result.ok) {
				addToast({ title: "Migration settings saved", color: "success" });
				await load();
			} else if (result.code === "INVALID") setFieldErrors(result.fieldErrors);
			else addToast({ title: "The cutoff job is running", description: "Wait for it to finish before changing the phase.", color: "warning" });
		} catch {
			addToast({ title: "Settings could not be saved", description: "Your changes are still here. Try again.", color: "danger" });
		} finally {
			setSaving(false);
		}
	}

	async function openCutoff() {
		setCutoffError(null);
		setConfirmation("");
		setCutoffCount(null);
		setCutoffOpen(true);
		try {
			setCutoffCount((await previewForcedCutoff()).count);
		} catch {
			setCutoffError("The number of subscriptions couldn't be loaded.");
		}
	}

	async function runCutoff() {
		setCutoffPending(true);
		setCutoffError(null);
		try {
			const result = await startForcedCutoff(confirmation);
			if (!result.success) {
				setReauth(true);
				return;
			}
			if (!result.started) {
				setCutoffError(result.code === "CONFIRMATION_MISMATCH" ? `Type ${CUTOFF_CONFIRMATION} exactly to confirm.` : "The cutoff job is already running.");
				return;
			}
			addToast({ title: "Cutoff started", description: `${result.count} subscriptions will be set to cancel at period end in the background.`, color: "success" });
			setCutoffOpen(false);
			await load();
		} catch {
			setCutoffError("The cutoff couldn't be started. Try again.");
		} finally {
			setCutoffPending(false);
		}
	}

	if (loadError)
		return (
			<Alert status='danger' className='mt-6'>
				<Alert.Indicator />
				<Alert.Content>
					<Alert.Title>Migration data couldn&apos;t be loaded</Alert.Title>
					<Alert.Description>
						<Button size='sm' variant='secondary' className='mt-2' onPress={() => void load()}>
							<IconRefresh size={16} aria-hidden='true' />
							Try again
						</Button>
					</Alert.Description>
				</Alert.Content>
			</Alert>
		);
	if (!overview || !draft)
		return (
			<div className='mt-10 flex justify-center'>
				<Spinner aria-label='Loading migration data' />
			</div>
		);

	const s = overview.settings;
	const cutoffRunning = Boolean(s.cutoffStartedAt && !s.cutoffCompletedAt);
	const moved = (overview.byState.complete ?? 0) + (overview.byState.stripe_cancel_scheduled ?? 0);
	const phase = PHASE_CHIP[s.phase];
	return (
		<div className='mt-6 flex flex-col gap-6 pb-10'>
			<Card role='region' aria-label='Migration overview'>
				<Card.Header className='flex w-full flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between'>
					<div>
						<h2 className='text-lg font-semibold'>Overview</h2>
						<Card.Description>Where Stripe subscribers stand in the move to Creem.</Card.Description>
					</div>
					<Chip color={phase.color} variant='soft'>
						Phase: {phase.label}
					</Chip>
				</Card.Header>
				<Card.Content className='flex flex-col gap-4'>
					<div className='grid grid-cols-2 gap-3 lg:grid-cols-4'>
						<Stat label='Stripe subscriptions left' value={overview.stripeRemaining} tone={overview.stripeRemaining ? "warning" : "success"} />
						<Stat label='Still renewing on Stripe' value={overview.stripeRenewing} />
						<Stat label='Moved to Creem' value={moved} tone={moved ? "success" : "default"} />
						<Stat label='Failed' value={overview.byState.failed ?? 0} tone={overview.byState.failed ? "danger" : "default"} />
					</div>
					<Table>
						<Table.ScrollContainer>
							<Table.Content aria-label='Moves by state' className='min-w-[560px]'>
								<Table.Header>
									<Table.Column isRowHeader>State</Table.Column>
									<Table.Column>Moves</Table.Column>
									<Table.Column>Meaning</Table.Column>
								</Table.Header>
								<Table.Body>
									{Object.keys(STATE_LABELS).map((state) => {
										const count = overview.byState[state] ?? 0;
										return (
											<Table.Row key={state} id={state}>
												<Table.Cell>
													<Chip size='sm' variant='soft' color={state === "failed" && count ? "danger" : state === "complete" || state === "stripe_cancel_scheduled" ? "success" : "default"}>
														{STATE_LABELS[state]}
													</Chip>
												</Table.Cell>
												<Table.Cell className={`tabular-nums ${count ? "font-semibold" : "text-muted"}`}>{count}</Table.Cell>
												<Table.Cell className='text-muted'>{STATE_HELP[state]}</Table.Cell>
											</Table.Row>
										);
									})}
								</Table.Body>
							</Table.Content>
						</Table.ScrollContainer>
					</Table>
				</Card.Content>
			</Card>

			<Card>
				<Card.Header>
					<h2 className='text-lg font-semibold'>Settings</h2>
					<Card.Description>Dates use your local time zone. Changes apply to new moves; a started move keeps the offer it was given.</Card.Description>
				</Card.Header>
				<Card.Content className='flex flex-col gap-6'>
					<Section title='Launch' description='Who sees the move and when the old subscriptions stop.'>
						<Select variant='secondary' selectedKey={draft.phase} onSelectionChange={(key) => setDraft({ ...draft, phase: key as MigrationSettingsInput["phase"] })} isDisabled={cutoffRunning}>
							<Label>Phase</Label>
							<Select.Trigger>
								<Select.Value />
								<Select.Indicator />
							</Select.Trigger>
							<Select.Popover>
								<ListBox>
									{PHASES.map((option) => (
										<ListBox.Item key={option.id} id={option.id} textValue={option.label}>
											{option.label}
											<ListBox.ItemIndicator />
										</ListBox.Item>
									))}
								</ListBox>
							</Select.Popover>
							<Description>Open shows the banner and the migration page to every Stripe subscriber.</Description>
						</Select>
						<NumberField fullWidth variant='secondary' minValue={0} maxValue={100} step={5} value={draft.creemRolloutPercent} onChange={(value) => setDraft({ ...draft, creemRolloutPercent: Number(value) || 0 })}>
							<Label>New checkouts on Creem (%)</Label>
							<NumberField.Group>
								<NumberField.DecrementButton />
								<NumberField.Input />
								<NumberField.IncrementButton />
							</NumberField.Group>
							<Description>100 sends every new subscriber to Creem at the new price.</Description>
						</NumberField>
						<DateTimeField label='Opens at' value={draft.opensAt} onChange={(opensAt) => setDraft({ ...draft, opensAt })} description='Leave empty to open as soon as the phase is Open.' errorMessage={fieldErrors.opensAt} />
						<DateTimeField label='Cutoff at' value={draft.cutoffAt} onChange={(cutoffAt) => setDraft({ ...draft, cutoffAt })} description='After this, the offer is gone and remaining Stripe subscriptions stop renewing.' errorMessage={fieldErrors.cutoffAt} />
					</Section>
					<Separator />
					<Section title='Offer' description='Extra free days on top of the time subscribers already paid for.'>
						<NumberField fullWidth variant='secondary' minValue={0} maxValue={120} value={draft.bonusDaysMonthly} onChange={(value) => setDraft({ ...draft, bonusDaysMonthly: Number(value) || 0 })}>
							<Label>Bonus days, monthly plans</Label>
							<NumberField.Group>
								<NumberField.DecrementButton />
								<NumberField.Input />
								<NumberField.IncrementButton />
							</NumberField.Group>
						</NumberField>
						<NumberField fullWidth variant='secondary' minValue={0} maxValue={120} value={draft.bonusDaysYearly} onChange={(value) => setDraft({ ...draft, bonusDaysYearly: Number(value) || 0 })}>
							<Label>Bonus days, yearly plans</Label>
							<NumberField.Group>
								<NumberField.DecrementButton />
								<NumberField.Input />
								<NumberField.IncrementButton />
							</NumberField.Group>
							<Description>Yearly trials are refused above Creem&apos;s 400 day limit.</Description>
						</NumberField>
						<div className='flex items-center justify-between gap-6 rounded-2xl bg-surface-secondary p-4 md:col-span-2'>
							<div>
								<p className='font-medium'>Allow moving after the cutoff</p>
								<p className='text-sm text-muted'>At the new price, without the bonus.</p>
							</div>
							<Switch isSelected={draft.lateMigrationAllowed} aria-label='Allow moving after the cutoff' onChange={(lateMigrationAllowed) => setDraft({ ...draft, lateMigrationAllowed })}>
								<Switch.Content>
									<Switch.Control>
										<Switch.Thumb />
									</Switch.Control>
								</Switch.Content>
							</Switch>
						</div>
					</Section>
					<Separator />
					<Section title='Reminders and early access' description='Emails before the cutoff, and accounts that can move while the phase is Closed.'>
						<TextField value={offsetsText} onChange={setOffsetsText} isInvalid={Boolean(fieldErrors.reminderOffsetsDays)}>
							<Label>Reminder emails (days before cutoff)</Label>
							<Input variant='secondary' placeholder='30, 14, 7, 3, 1' />
							{fieldErrors.reminderOffsetsDays ? <p className='text-sm text-danger'>{fieldErrors.reminderOffsetsDays}</p> : <Description>Sent to subscribers who haven&apos;t moved yet.</Description>}
						</TextField>
						<TextField value={allowlistText} onChange={setAllowlistText}>
							<Label>Allowlist (user IDs)</Label>
							<TextArea variant='secondary' rows={3} placeholder='One Clipify user ID per line' />
							<Description>These users get the Creem checkout and the migration page early.</Description>
						</TextField>
					</Section>
				</Card.Content>
				<Card.Footer className='flex justify-end'>
					<Button variant='primary' isPending={saving} onPress={() => void save()}>
						<IconDeviceFloppy size={18} aria-hidden='true' />
						Save settings
					</Button>
				</Card.Footer>
			</Card>

			<div className='grid gap-6 xl:grid-cols-2'>
				<Card>
					<Card.Header>
						<h2 className='text-lg font-semibold'>First Creem charges</h2>
						<Card.Description>Moved subscribers whose first Creem charge is in the next 14 days.</Card.Description>
					</Card.Header>
					<Card.Content>
						{overview.upcomingCharges.length ? (
							<Table>
								<Table.ScrollContainer>
									<Table.Content aria-label='First Creem charges in the next 14 days'>
										<Table.Header>
											<Table.Column isRowHeader>Subscriber</Table.Column>
											<Table.Column>First charge</Table.Column>
											<Table.Column>Price</Table.Column>
										</Table.Header>
										<Table.Body>
											{overview.upcomingCharges.map((row) => (
												<Table.Row key={row.id} id={row.id}>
													<Table.Cell>{row.username}</Table.Cell>
													<Table.Cell className='tabular-nums'>
														<LocalizedDate value={row.firstChargeAt} />
													</Table.Cell>
													<Table.Cell>
														<Chip size='sm' variant='soft' color={row.legacyPrice ? "success" : "default"}>
															{row.legacyPrice ? "Legacy" : "New"}, {row.planCycle}
														</Chip>
													</Table.Cell>
												</Table.Row>
											))}
										</Table.Body>
									</Table.Content>
								</Table.ScrollContainer>
							</Table>
						) : (
							<p className='rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted'>No first charges in the next 14 days.</p>
						)}
					</Card.Content>
				</Card>
				<Card>
					<Card.Header>
						<h2 className='text-lg font-semibold'>Recent problems</h2>
						<Card.Description>Moves that failed or need a look.</Card.Description>
					</Card.Header>
					<Card.Content>
						{overview.recentFailures.length ? (
							<Table>
								<Table.ScrollContainer>
									<Table.Content aria-label='Recent problems'>
										<Table.Header>
											<Table.Column isRowHeader>Subscriber</Table.Column>
											<Table.Column>State</Table.Column>
											<Table.Column>Details</Table.Column>
										</Table.Header>
										<Table.Body>
											{overview.recentFailures.map((row) => (
												<Table.Row key={row.id} id={row.id}>
													<Table.Cell>{row.username}</Table.Cell>
													<Table.Cell>
														<Chip size='sm' variant='soft' color='danger'>
															{STATE_LABELS[row.state] ?? row.state}
														</Chip>
													</Table.Cell>
													<Table.Cell className='text-muted'>{row.lastError ?? "No details"}</Table.Cell>
												</Table.Row>
											))}
										</Table.Body>
									</Table.Content>
								</Table.ScrollContainer>
							</Table>
						) : (
							<p className='rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted'>No failed moves.</p>
						)}
					</Card.Content>
				</Card>
			</div>

			<Card className='border border-danger/30'>
				<Card.Header className='flex w-full flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between'>
					<div className='max-w-2xl'>
						<h2 className='text-lg font-semibold text-danger'>Force cutoff</h2>
						<Card.Description>Sets every remaining Stripe subscription to cancel at the end of its paid period. Nobody loses time they paid for. Subscribers get an email that tells them to subscribe again on Creem.</Card.Description>
					</div>
					<Button variant='danger' className='shrink-0' isDisabled={cutoffRunning} onPress={() => void openCutoff()}>
						<IconAlertTriangle size={18} aria-hidden='true' />
						Start cutoff
					</Button>
				</Card.Header>
				{s.cutoffCompletedAt || cutoffRunning ? (
					<Card.Content>
						{s.cutoffCompletedAt ? (
							<Alert status='success'>
								<Alert.Indicator />
								<Alert.Content>
									<Alert.Description>
										Cutoff finished <LocalizedDate value={s.cutoffCompletedAt} showTime />.
									</Alert.Description>
								</Alert.Content>
							</Alert>
						) : (
							<Alert status='warning'>
								<Alert.Indicator />
								<Alert.Content>
									<Alert.Description>
										Cutoff running since <LocalizedDate value={s.cutoffStartedAt!} showTime />. {overview.stripeRenewing} subscriptions left.
									</Alert.Description>
								</Alert.Content>
							</Alert>
						)}
					</Card.Content>
				) : null}
			</Card>

			<Modal.Backdrop isOpen={cutoffOpen} onOpenChange={setCutoffOpen}>
				<Modal.Container>
					<Modal.Dialog>
						<Modal.CloseTrigger />
						<Modal.Header>
							<Modal.Heading>Cancel remaining Stripe subscriptions?</Modal.Heading>
						</Modal.Header>
						<Modal.Body className='flex flex-col gap-4'>
							<p>{cutoffCount === null ? "Counting subscriptions…" : `${cutoffCount} Stripe subscriptions will stop renewing. Each keeps its paid time and ends at its own period end.`}</p>
							<TextField value={confirmation} onChange={setConfirmation} autoFocus>
								<Label>Type {CUTOFF_CONFIRMATION} to confirm</Label>
								<Input variant='secondary' autoComplete='off' />
							</TextField>
							{cutoffError ? (
								<p role='alert' className='text-sm text-danger'>
									{cutoffError}
								</p>
							) : null}
						</Modal.Body>
						<Modal.Footer>
							<Button variant='tertiary' onPress={() => setCutoffOpen(false)}>
								Keep them
							</Button>
							<Button variant='danger' isPending={cutoffPending} isDisabled={confirmation.trim() !== CUTOFF_CONFIRMATION || cutoffCount === null} onPress={() => void runCutoff()}>
								Start cutoff
							</Button>
						</Modal.Footer>
					</Modal.Dialog>
				</Modal.Container>
			</Modal.Backdrop>
			<ReauthenticationModal isOpen={reauth} onClose={() => setReauth(false)} callbackURL='/admin/migration' errorCallbackURL='/admin/migration?verification=failed' />
		</div>
	);
}
