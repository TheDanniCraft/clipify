"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Chip, Description, Input, Label, ListBox, Modal, NumberField, Select, Spinner, Switch, TextArea, TextField } from "@heroui/react";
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

function Stat({ label, value, tone = "default" }: { label: string; value: number | string; tone?: "default" | "warning" | "danger" | "success" }) {
	return (
		<Card variant='secondary'>
			<Card.Header>
				<Card.Description>{label}</Card.Description>
				<Card.Title className={tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : tone === "success" ? "text-success" : undefined}>{value}</Card.Title>
			</Card.Header>
		</Card>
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
	return (
		<div className='mt-6 flex flex-col gap-6 pb-10'>
			<div className='grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
				<Stat label='Stripe subscriptions left' value={overview.stripeRemaining} tone={overview.stripeRemaining ? "warning" : "success"} />
				<Stat label='Stripe still renewing' value={overview.stripeRenewing} />
				<Stat label='Moves complete' value={(overview.byState.complete ?? 0) + (overview.byState.stripe_cancel_scheduled ?? 0)} tone='success' />
				<Stat label='Failed' value={overview.byState.failed ?? 0} tone={overview.byState.failed ? "danger" : "default"} />
			</div>

			<Card>
				<Card.Header>
					<Card.Title>Moves by state</Card.Title>
				</Card.Header>
				<Card.Content className='flex flex-wrap gap-2'>
					{Object.keys(STATE_LABELS).map((state) => (
						<Chip key={state} variant='soft' color={state === "failed" ? "danger" : state === "complete" ? "success" : "default"}>
							{STATE_LABELS[state]}: {overview.byState[state] ?? 0}
						</Chip>
					))}
				</Card.Content>
			</Card>

			<Card>
				<Card.Header>
					<Card.Title>Settings</Card.Title>
					<Card.Description>Dates use your local time zone. Changes apply to new moves; a started move keeps the offer it was given.</Card.Description>
				</Card.Header>
				<Card.Content className='grid gap-5 md:grid-cols-2'>
					<Select variant='secondary' selectedKey={draft.phase} onSelectionChange={(key) => setDraft({ ...draft, phase: key as MigrationSettingsInput["phase"] })} isDisabled={cutoffRunning}>
						<Label>Phase</Label>
						<Select.Trigger>
							<Select.Value />
							<Select.Indicator />
						</Select.Trigger>
						<Select.Popover>
							<ListBox>
								{PHASES.map((phase) => (
									<ListBox.Item key={phase.id} id={phase.id} textValue={phase.label}>
										{phase.label}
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
					<DateTimeField label='Opens at' value={draft.opensAt} onChange={(opensAt) => setDraft({ ...draft, opensAt })} description='Launch (T0). Leave empty to open as soon as the phase is Open.' errorMessage={fieldErrors.opensAt} />
					<DateTimeField label='Cutoff at' value={draft.cutoffAt} onChange={(cutoffAt) => setDraft({ ...draft, cutoffAt })} description='After this, the offer is gone and remaining Stripe subscriptions stop renewing.' errorMessage={fieldErrors.cutoffAt} />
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
					<TextField value={offsetsText} onChange={setOffsetsText} isInvalid={Boolean(fieldErrors.reminderOffsetsDays)}>
						<Label>Reminder emails (days before cutoff)</Label>
						<Input variant='secondary' placeholder='30, 14, 7, 3, 1' />
						{fieldErrors.reminderOffsetsDays ? <p className='text-sm text-danger'>{fieldErrors.reminderOffsetsDays}</p> : <Description>Sent to subscribers who haven&apos;t moved yet.</Description>}
					</TextField>
					<div className='flex items-center justify-between gap-6 rounded-2xl bg-surface-secondary p-4'>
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
					<TextField className='md:col-span-2' value={allowlistText} onChange={setAllowlistText}>
						<Label>Allowlist (user IDs)</Label>
						<TextArea variant='secondary' rows={3} placeholder='One Clipify user ID per line' />
						<Description>These users use Creem checkout and see the migration page even while the phase is Closed.</Description>
					</TextField>
				</Card.Content>
				<Card.Footer className='flex justify-end'>
					<Button variant='primary' isPending={saving} onPress={() => void save()}>
						<IconDeviceFloppy size={18} aria-hidden='true' />
						Save settings
					</Button>
				</Card.Footer>
			</Card>

			<div className='grid gap-6 lg:grid-cols-2'>
				<Card>
					<Card.Header>
						<Card.Title>First Creem charges in the next 14 days</Card.Title>
					</Card.Header>
					<Card.Content>
						{overview.upcomingCharges.length ? (
							<ul className='divide-y divide-separator text-sm'>
								{overview.upcomingCharges.map((row) => (
									<li key={row.id} className='flex justify-between gap-4 py-2'>
										<span>{row.username}</span>
										<span className='text-muted'>
											<LocalizedDate value={row.firstChargeAt} /> {row.legacyPrice ? "(legacy price)" : ""}
										</span>
									</li>
								))}
							</ul>
						) : (
							<p className='text-sm text-muted'>No first charges in the next 14 days.</p>
						)}
					</Card.Content>
				</Card>
				<Card>
					<Card.Header>
						<Card.Title>Recent problems</Card.Title>
					</Card.Header>
					<Card.Content>
						{overview.recentFailures.length ? (
							<ul className='divide-y divide-separator text-sm'>
								{overview.recentFailures.map((row) => (
									<li key={row.id} className='py-2'>
										<p className='font-medium'>
											{row.username} <span className='text-muted'>({STATE_LABELS[row.state] ?? row.state})</span>
										</p>
										<p className='text-muted'>{row.lastError ?? "No details"}</p>
									</li>
								))}
							</ul>
						) : (
							<p className='text-sm text-muted'>No failed moves.</p>
						)}
					</Card.Content>
				</Card>
			</div>

			<Card>
				<Card.Header>
					<Card.Title>Force cutoff</Card.Title>
					<Card.Description>Sets every remaining Stripe subscription to cancel at the end of its paid period. Nobody loses time they paid for. Subscribers get an email that tells them to subscribe again on Creem.</Card.Description>
				</Card.Header>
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
					) : cutoffRunning ? (
						<Alert status='warning'>
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Description>
									Cutoff running since <LocalizedDate value={s.cutoffStartedAt!} showTime />. {overview.stripeRenewing} subscriptions left.
								</Alert.Description>
							</Alert.Content>
						</Alert>
					) : null}
				</Card.Content>
				<Card.Footer className='flex justify-end'>
					<Button variant='danger' isDisabled={cutoffRunning} onPress={() => void openCutoff()}>
						<IconAlertTriangle size={18} aria-hidden='true' />
						Cancel all remaining Stripe subscriptions at period end
					</Button>
				</Card.Footer>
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
