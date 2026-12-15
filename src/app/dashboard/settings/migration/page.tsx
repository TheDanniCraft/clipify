import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { IconCircleCheckFilled, IconClockHour4, IconCreditCard } from "@tabler/icons-react";
import DashboardNavbar from "@components/dashboardNavbar";
import LocalizedDate from "@components/localizedDate";
import { AlertContent, AlertDescription, AlertIndicator, AlertRoot, AlertTitle, Card, CardContent, Chip } from "@components/heroui-client";
import { getAuthActorContext } from "@/auth/session";
import { getMigrationState } from "@actions/billingMigration";
import type { MigrationStage, MigrationView } from "@actions/billingMigration";
import OfferView from "./offer-view";
import { days, Hero, SectionCard, SplitLayout, Steps, SummaryRow, type Step } from "./migration-parts";
import CheckoutRefresher from "./checkout-refresher";

type Migration = NonNullable<MigrationView["migration"]>;

const ORDER: MigrationStage[] = ["not_started", "checkout_open", "checkout_done", "creem_active", "stripe_cancel_scheduled", "complete"];

function ProgressView({ migration, stage }: { migration: Migration; stage: MigrationStage }) {
	const reached = ORDER.indexOf(stage);
	const complete = stage === "complete";
	const definitions: Array<{ stage: MigrationStage; title: string; description: ReactNode; when?: ReactNode }> = [
		{ stage: "checkout_done", title: "Card entered", description: "You entered your card on the new checkout." },
		{ stage: "creem_active", title: "New subscription started", description: "Nothing is charged until your free days are used up." },
		{ stage: "stripe_cancel_scheduled", title: "Old one stops renewing", description: "It won't charge you again." },
	];
	const firstPending = definitions.findIndex((step) => ORDER.indexOf(step.stage) > reached);
	const steps: Step[] = definitions.map((step, index) => ({ key: step.stage, title: step.title, description: step.description, when: step.when, state: ORDER.indexOf(step.stage) <= reached ? "done" : index === firstPending ? "current" : "upcoming" }));
	const doneCount = steps.filter((step) => step.state === "done").length;

	const hero = (
		<Hero
			eyebrow={
				<Chip color={complete ? "success" : "accent"} variant='soft' size='sm' className='self-start'>
					{complete ? "Complete" : doneCount === steps.length ? "Almost done" : `${doneCount} of ${steps.length} done`}
				</Chip>
			}
			title={complete ? "Your subscription has moved" : "You're all set, the rest happens by itself"}
		>
			{migration.legacyPrice ? "You keep your current price for as long as you stay subscribed." : "Your subscription continues at the current price."} There&apos;s nothing else you need to do.
		</Hero>
	);

	const summary = (
		<Card>
			<CardContent className='gap-0 p-1 sm:p-2'>
				<div className='flex items-center gap-3'>
					<span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${complete ? "bg-success/10 text-success" : "bg-accent/10 text-accent"}`}>
						<IconCircleCheckFilled aria-hidden='true' size={22} />
					</span>
					<div>
						<p className='text-xs font-medium uppercase tracking-wide text-muted'>Summary</p>
						<p className='text-lg font-semibold'>Clipify Pro, {migration.planCycle === "yearly" ? "yearly" : "monthly"}</p>
					</div>
				</div>
				<div className='mt-3 divide-y divide-border border-t border-border'>
					<SummaryRow label='First charge'>{migration.firstChargeAt ? <LocalizedDate value={migration.firstChargeAt} /> : "Not scheduled yet"}</SummaryRow>
					<SummaryRow label='Old subscription ends'>{migration.stripePeriodEnd ? <LocalizedDate value={migration.stripePeriodEnd} /> : "Already closed"}</SummaryRow>
					<SummaryRow label='Free days before then'>{days(migration.trialDays)}</SummaryRow>
					{migration.bonusDays ? <SummaryRow label='Bonus for moving'>+ {days(migration.bonusDays)}</SummaryRow> : null}
				</div>
			</CardContent>
		</Card>
	);

	return (
		<SplitLayout hero={hero} summary={summary}>
			<SectionCard title='Progress'>
				<Steps steps={steps} label='Move progress' />
				<div role='status' className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${complete ? "bg-success/10" : "bg-surface-secondary"}`}>
					{complete ? <IconCircleCheckFilled aria-hidden='true' size={22} className='shrink-0 text-success' /> : <IconClockHour4 aria-hidden='true' size={22} className='shrink-0 text-muted' />}
					<p className='text-sm'>
						{complete ? (
							<>
								<span className='font-medium'>All done.</span> You&apos;re fully on the new payment provider.
							</>
						) : (
							<>
								<span className='font-medium'>
									Finishes by itself
									{migration.stripePeriodEnd ? (
										<>
											{" "}
											on <LocalizedDate value={migration.stripePeriodEnd} />
										</>
									) : null}
								</span>
								, when your old subscription ends. No action needed.
							</>
						)}
					</p>
				</div>
			</SectionCard>
		</SplitLayout>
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
		<Card className='mx-auto w-full max-w-xl'>
			<CardContent className='items-center gap-3 py-8 text-center'>
				<span className='flex size-12 items-center justify-center rounded-2xl bg-surface-secondary text-muted'>
					<IconCreditCard aria-hidden='true' size={24} />
				</span>
				<h2 className='text-xl font-semibold'>{copy.title}</h2>
				<p className='text-pretty text-sm text-muted'>{copy.body}</p>
			</CardContent>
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
			<div className='mt-6 flex flex-col gap-6 pb-10'>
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
						{view.migration && view.stage !== "checkout_open" && view.stage !== "not_started" ? <ProgressView migration={view.migration} stage={view.stage} /> : view.offer ? <OfferView offer={view.offer} yearly={view.yearlyOffer} openCycle={view.stage === "checkout_open" ? (view.migration?.planCycle ?? null) : null} stage={view.stage} cutoffAt={view.cutoffAt} /> : view.ineligibleReason ? <Ineligible reason={view.ineligibleReason} /> : null}
					</>
				)}
			</div>
		</DashboardNavbar>
	);
}
