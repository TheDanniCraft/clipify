import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { IconCheck } from "@tabler/icons-react";
import DashboardNavbar from "@components/dashboardNavbar";
import LocalizedDate from "@components/localizedDate";
import { AlertContent, AlertDescription, AlertIndicator, AlertRoot, AlertTitle, Card, CardContent, CardHeader, Chip } from "@components/heroui-client";
import { getAuthActorContext } from "@/auth/session";
import { getMigrationState } from "@actions/billingMigration";
import type { MigrationStage, MigrationView } from "@actions/billingMigration";
import MigrationAction from "./migration-action";
import CheckoutRefresher from "./checkout-refresher";

type Migration = NonNullable<MigrationView["migration"]>;
type Offer = NonNullable<MigrationView["offer"]>;

const ORDER: MigrationStage[] = ["not_started", "checkout_open", "checkout_done", "creem_active", "stripe_cancel_scheduled", "complete"];

function Fact({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
	return (
		<div className='min-w-0'>
			<p className='text-xs text-muted'>{label}</p>
			<p className='mt-1 text-lg font-semibold tabular-nums'>{children}</p>
			{note ? <p className='mt-0.5 text-sm text-muted'>{note}</p> : null}
		</div>
	);
}

type Step = { key: string; title: string; description: ReactNode; state: "done" | "current" | "upcoming"; when?: ReactNode };

/** Vertical timeline shared by the offer (what will happen) and the progress view (what has happened). */
function Timeline({ steps, label }: { steps: Step[]; label: string }) {
	return (
		<ol className='flex flex-col' aria-label={label}>
			{steps.map((step, index) => {
				const last = index === steps.length - 1;
				return (
					<li key={step.key} className='flex gap-4' aria-current={step.state === "current" ? "step" : undefined}>
						<div className='flex flex-col items-center'>
							<span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${step.state === "done" ? "bg-success text-success-foreground" : step.state === "current" ? "bg-accent text-accent-foreground ring-4 ring-accent/20" : "border border-border bg-surface text-muted"}`}>{step.state === "done" ? <IconCheck aria-hidden='true' size={16} stroke={3} /> : index + 1}</span>
							{last ? null : <span aria-hidden='true' className={`my-1 w-px flex-1 ${step.state === "done" ? "bg-success/60" : "bg-border"}`} />}
						</div>
						<div className={`min-w-0 flex-1 ${last ? "" : "pb-6"}`}>
							<div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
								<p className={`font-medium ${step.state === "upcoming" ? "text-muted" : ""}`}>
									{step.title}
									<span className='sr-only'>{step.state === "done" ? " (done)" : step.state === "current" ? " (in progress)" : " (upcoming)"}</span>
								</p>
								{step.when ? (
									<Chip size='sm' variant='soft' color={step.state === "current" ? "accent" : "default"} className='tabular-nums'>
										{step.when}
									</Chip>
								) : null}
							</div>
							<p className='mt-0.5 text-sm text-muted'>{step.description}</p>
						</div>
					</li>
				);
			})}
		</ol>
	);
}

function cycleUnit(cycle: "monthly" | "yearly") {
	return cycle === "yearly" ? "year" : "month";
}

function OfferView({ offer, stage, cutoffAt }: { offer: Offer; stage: MigrationStage; cutoffAt: string | null }) {
	const oldEndsLater = Boolean(offer.stripePeriodEnd && offer.stripeAction !== "cancel_now");
	const steps: Step[] = [
		{ key: "today", title: "Enter your card on the new checkout", description: "It's verified without a charge. You keep Pro the whole time.", state: "current", when: "Today" },
		oldEndsLater ? { key: "old", title: "Your old subscription ends", description: "It doesn't renew, so you're never charged twice.", state: "upcoming", when: <LocalizedDate value={offer.stripePeriodEnd!} /> } : { key: "old", title: "Your old subscription closes", description: "It's closed when you move, so it can't charge you again.", state: "upcoming", when: "When you move" },
		{ key: "charge", title: "First charge on the new provider", description: `${offer.price.formatted} per ${cycleUnit(offer.cycle)} from then on.`, state: "upcoming", when: <LocalizedDate value={offer.firstChargeAt} /> },
	];
	const freeNote = offer.bonusDays ? `${offer.remainingDays} paid + ${offer.bonusDays} bonus days` : offer.remainingDays ? "The days you already paid for" : "No paid days left to carry over";
	return (
		<Card>
			<CardHeader className='flex w-full flex-col items-start gap-4 sm:flex-row sm:items-start sm:justify-between'>
				<div>
					<p className='text-xl font-semibold'>Keep Pro on the new checkout</p>
					<p className='text-sm text-muted'>Your card can&apos;t be moved for you, so enter it once. Nothing is charged today.</p>
				</div>
				<MigrationAction label={stage === "checkout_open" ? "Continue to checkout" : "Move my subscription"} isDisabled={Boolean(offer.blockedUntil)} />
			</CardHeader>
			<CardContent className='space-y-6'>
				{offer.blockedUntil ? (
					<AlertRoot status='warning'>
						<AlertIndicator />
						<AlertContent>
							<AlertTitle>You can move right after your renewal</AlertTitle>
							<AlertDescription>
								Your subscription renews in the next two days. To avoid a double charge, moving opens again <LocalizedDate value={offer.blockedUntil} showTime />.
							</AlertDescription>
						</AlertContent>
					</AlertRoot>
				) : null}
				<Card variant='secondary'>
					<CardHeader className='flex w-full flex-row items-center justify-between gap-3'>
						<p className='text-lg font-semibold'>Your offer</p>
						{offer.legacyPrice ? (
							<Chip color='success' variant='soft'>
								Price locked
							</Chip>
						) : null}
					</CardHeader>
					<CardContent className='grid gap-5 sm:grid-cols-3'>
						<Fact label='Your price' note={offer.legacyPrice ? `New subscribers pay ${offer.standardPrice.formatted}` : "Same as today"}>
							{offer.price.formatted} / {cycleUnit(offer.cycle)}
						</Fact>
						<Fact label='Free before the first charge' note={freeNote}>
							{offer.trialDays} days
						</Fact>
						<Fact
							label='First charge'
							note={
								cutoffAt ? (
									<>
										Offer ends <LocalizedDate value={cutoffAt} />
									</>
								) : undefined
							}
						>
							<LocalizedDate value={offer.firstChargeAt} />
						</Fact>
					</CardContent>
				</Card>
				<div>
					<p className='mb-4 text-sm font-semibold'>What happens next</p>
					<Timeline steps={steps} label='What happens when you move' />
				</div>
			</CardContent>
		</Card>
	);
}

function ProgressView({ migration, stage }: { migration: Migration; stage: MigrationStage }) {
	const reached = ORDER.indexOf(stage);
	const definitions: Array<{ stage: MigrationStage; title: string; description: ReactNode; when?: ReactNode }> = [
		{ stage: "checkout_done", title: "Card entered", description: "You entered your card on the new checkout." },
		{ stage: "creem_active", title: "New subscription started", description: "It's running now. Nothing is charged until your free days are used up." },
		{ stage: "stripe_cancel_scheduled", title: "Old subscription stops renewing", description: "It won't charge you again." },
		{
			stage: "complete",
			title: "All done",
			description: stage === "complete" ? "You're fully on the new payment provider." : "This finishes by itself when your old subscription ends.",
			when: migration.stripePeriodEnd && stage !== "complete" ? <LocalizedDate value={migration.stripePeriodEnd} /> : undefined,
		},
	];
	const firstPending = definitions.findIndex((step) => ORDER.indexOf(step.stage) > reached);
	const steps: Step[] = definitions.map((step, index) => ({ key: step.stage, title: step.title, description: step.description, when: step.when, state: ORDER.indexOf(step.stage) <= reached ? "done" : index === firstPending ? "current" : "upcoming" }));
	const doneCount = steps.filter((step) => step.state === "done").length;
	const complete = stage === "complete";
	return (
		<Card>
			<CardHeader className='flex w-full flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between'>
				<div>
					<p className='text-xl font-semibold'>{complete ? "Your subscription has moved" : "Your move is in progress"}</p>
					<p className='text-sm text-muted'>{migration.legacyPrice ? "You keep your current price for as long as you stay subscribed." : "Your subscription continues at the current price."}</p>
				</div>
				<Chip color={complete ? "success" : "accent"} variant='soft'>
					{complete ? "Complete" : `${doneCount} of ${steps.length} done`}
				</Chip>
			</CardHeader>
			<CardContent className='space-y-6'>
				<Card variant='secondary'>
					<CardContent className='grid gap-5 sm:grid-cols-3'>
						<Fact label='First charge on the new provider'>{migration.firstChargeAt ? <LocalizedDate value={migration.firstChargeAt} /> : "Not scheduled yet"}</Fact>
						<Fact label='Old subscription ends'>{migration.stripePeriodEnd ? <LocalizedDate value={migration.stripePeriodEnd} /> : "Already closed"}</Fact>
						<Fact label='Bonus'>{migration.bonusDays ? `${migration.bonusDays} free days` : "None"}</Fact>
					</CardContent>
				</Card>
				<Timeline steps={steps} label='Move progress' />
			</CardContent>
		</Card>
	);
}

function Ineligible({ reason }: { reason: NonNullable<MigrationView["ineligibleReason"]> }) {
	const copy = {
		no_subscription: { title: "There's nothing to move", body: "You don't have a Pro subscription on the old payment provider. If you'd like Pro, you can subscribe from your billing settings." },
		window_closed: { title: "Moving isn't open yet", body: "You'll get an email when you can move your subscription. Until then, nothing changes for you." },
		discount: { title: "We'll move this one with you", body: "Your subscription has a discount that can't move automatically. Reply to any Clipify email or contact support and we'll sort it out." },
		trial_too_long: { title: "We'll move this one with you", body: "Your remaining paid time is longer than the new checkout allows. Contact support and we'll sort it out." },
	}[reason];
	return (
		<Card>
			<CardHeader>
				<p className='text-xl font-semibold'>{copy.title}</p>
				<p className='text-sm text-muted'>{copy.body}</p>
			</CardHeader>
		</Card>
	);
}

export default async function BillingMigrationPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
	const actor = await getAuthActorContext();
	if (!actor) redirect("/login?returnUrl=%2Fdashboard%2Fsettings%2Fmigration");
	const params = await searchParams;
	const state = await getMigrationState();
	if (!state.ok && state.code === "UNAUTHORIZED") redirect("/dashboard/settings?tab=billing");
	const view = state.ok ? state.view : null;
	const returnedFromCheckout = params.checkout === "success";
	const waitingForWebhook = Boolean(view && returnedFromCheckout && (view.stage === "not_started" || view.stage === "checkout_open"));

	return (
		<DashboardNavbar user={actor.user} title='Move your subscription' tagline='Clipify Pro is moving to a new payment provider'>
			<CheckoutRefresher active={waitingForWebhook} />
			<div className='mt-6 flex flex-col gap-4 pb-10'>
				{!view ? (
					<AlertRoot status='danger'>
						<AlertIndicator />
						<AlertContent>
							<AlertTitle>Your subscription details couldn&apos;t be loaded</AlertTitle>
							<AlertDescription>Refresh the page to try again. Nothing about your subscription has changed.</AlertDescription>
						</AlertContent>
					</AlertRoot>
				) : (
					<>
						{waitingForWebhook ? (
							<AlertRoot status='accent'>
								<AlertIndicator />
								<AlertContent>
									<AlertTitle>Thanks, we&apos;re confirming your checkout</AlertTitle>
									<AlertDescription>This usually takes a few seconds. The page updates by itself.</AlertDescription>
								</AlertContent>
							</AlertRoot>
						) : null}
						{view.migration && view.stage !== "checkout_open" && view.stage !== "not_started" ? <ProgressView migration={view.migration} stage={view.stage} /> : view.offer ? <OfferView offer={view.offer} stage={view.stage} cutoffAt={view.cutoffAt} /> : view.ineligibleReason ? <Ineligible reason={view.ineligibleReason} /> : null}
					</>
				)}
			</div>
		</DashboardNavbar>
	);
}
