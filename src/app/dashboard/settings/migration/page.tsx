import { redirect } from "next/navigation";
import { IconCalendarDollar, IconCircleCheck, IconCircleDashed, IconCreditCard, IconGift, IconLoader2 } from "@tabler/icons-react";
import DashboardNavbar from "@components/dashboardNavbar";
import LocalizedDate from "@components/localizedDate";
import { AlertContent, AlertDescription, AlertRoot, AlertTitle, CardContent, CardDescription, CardHeader, CardRoot, CardTitle, Chip } from "@components/heroui-client";
import { getAuthActorContext } from "@/auth/session";
import { getMigrationState } from "@actions/billingMigration";
import type { MigrationStage, MigrationView } from "@actions/billingMigration";
import MigrationAction from "./migration-action";
import CheckoutRefresher from "./checkout-refresher";

const STEPS: Array<{ stage: MigrationStage; label: string; description: string }> = [
	{ stage: "checkout_done", label: "Payment details entered", description: "You entered your card on the new checkout." },
	{ stage: "creem_active", label: "New subscription started", description: "Your new subscription is running, and nothing is charged until your free time ends." },
	{ stage: "stripe_cancel_scheduled", label: "Old subscription stops renewing", description: "Your old subscription won't charge you again." },
	{ stage: "complete", label: "All done", description: "You're fully on the new payment provider." },
];
const ORDER: MigrationStage[] = ["not_started", "checkout_open", "checkout_done", "creem_active", "stripe_cancel_scheduled", "complete"];

function ProgressList({ stage }: { stage: MigrationStage }) {
	const reached = ORDER.indexOf(stage);
	const firstPending = STEPS.findIndex((step) => ORDER.indexOf(step.stage) > reached);
	return (
		<ol className='flex flex-col gap-4' aria-label='Move progress'>
			{STEPS.map((step, index) => {
				const position = ORDER.indexOf(step.stage);
				const done = reached >= position;
				const current = index === firstPending;
				const Icon = done ? IconCircleCheck : current ? IconLoader2 : IconCircleDashed;
				return (
					<li key={step.stage} className='flex gap-3' aria-current={current ? "step" : undefined}>
						<Icon aria-hidden='true' size={22} className={done ? "shrink-0 text-success" : current ? "shrink-0 text-accent" : "shrink-0 text-muted"} />
						<div>
							<p className='font-medium'>
								{step.label}
								<span className='sr-only'>{done ? " (done)" : current ? " (in progress)" : " (pending)"}</span>
							</p>
							<p className='text-sm text-muted'>{step.description}</p>
						</div>
					</li>
				);
			})}
		</ol>
	);
}

function cycleLabel(cycle: "monthly" | "yearly") {
	return cycle === "yearly" ? "Yearly" : "Monthly";
}

function Ineligible({ reason }: { reason: NonNullable<MigrationView["ineligibleReason"]> }) {
	const copy = {
		no_subscription: { title: "There's nothing to move", body: "You don't have a Pro subscription on the old payment provider. If you'd like Pro, you can subscribe from your billing settings." },
		window_closed: { title: "Moving isn't open yet", body: "You'll get an email when you can move your subscription. Until then, nothing changes for you." },
		discount: { title: "We'll move this one with you", body: "Your subscription has a discount that can't move automatically. Reply to any Clipify email or contact support and we'll sort it out." },
		trial_too_long: { title: "We'll move this one with you", body: "Your remaining paid time is longer than the new checkout allows. Contact support and we'll sort it out." },
	}[reason];
	return (
		<AlertRoot status='default'>
			<AlertContent>
				<AlertTitle>{copy.title}</AlertTitle>
				<AlertDescription>{copy.body}</AlertDescription>
			</AlertContent>
		</AlertRoot>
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
						<AlertContent>
							<AlertTitle>Your subscription details couldn&apos;t be loaded</AlertTitle>
							<AlertDescription>Refresh the page to try again. Nothing about your subscription has changed.</AlertDescription>
						</AlertContent>
					</AlertRoot>
				) : (
					<>
						{waitingForWebhook ? (
							<AlertRoot status='accent'>
								<AlertContent>
									<AlertTitle>Thanks, we&apos;re confirming your checkout</AlertTitle>
									<AlertDescription>This usually takes a few seconds. The page updates by itself.</AlertDescription>
								</AlertContent>
							</AlertRoot>
						) : null}

						{view.migration && view.stage !== "checkout_open" ? (
							<CardRoot>
								<CardHeader>
									<CardTitle>{view.stage === "complete" ? "Your subscription has moved" : "Your move is in progress"}</CardTitle>
									<CardDescription>{view.migration.legacyPrice ? "You keep your current price for as long as you stay subscribed." : "Your subscription continues at the current price."}</CardDescription>
								</CardHeader>
								<CardContent className='grid gap-6 md:grid-cols-[1fr_auto]'>
									<ProgressList stage={view.stage} />
									<dl className='grid content-start gap-4 rounded-2xl bg-surface-secondary p-5 text-sm'>
										{view.migration.firstChargeAt ? (
											<div>
												<dt className='text-muted'>First charge on the new provider</dt>
												<dd className='font-medium'>
													<LocalizedDate value={view.migration.firstChargeAt} />
												</dd>
											</div>
										) : null}
										{view.migration.stripePeriodEnd ? (
											<div>
												<dt className='text-muted'>Old subscription ends</dt>
												<dd className='font-medium'>
													<LocalizedDate value={view.migration.stripePeriodEnd} />
												</dd>
											</div>
										) : null}
										{view.migration.bonusDays ? (
											<div>
												<dt className='text-muted'>Bonus</dt>
												<dd className='font-medium'>{view.migration.bonusDays} free days</dd>
											</div>
										) : null}
									</dl>
								</CardContent>
							</CardRoot>
						) : view.offer ? (
							<>
								<div className='grid gap-4 md:grid-cols-3'>
									<CardRoot variant='secondary'>
										<CardHeader className='gap-3'>
											<div className='flex size-10 items-center justify-center rounded-xl bg-accent/10 text-accent'>
												<IconCreditCard aria-hidden='true' size={20} />
											</div>
											<div>
												<CardDescription>Your price</CardDescription>
												<CardTitle>
													{view.offer.price.formatted} / {view.offer.cycle === "yearly" ? "year" : "month"}
												</CardTitle>
											</div>
										</CardHeader>
										<CardContent className='flex flex-wrap items-center gap-2 text-sm text-muted'>
											{view.offer.legacyPrice ? (
												<>
													<Chip size='sm' color='success' variant='soft'>
														Price locked
													</Chip>
													<span>New subscribers pay {view.offer.standardPrice.formatted}.</span>
												</>
											) : (
												<span>{cycleLabel(view.offer.cycle)} billing, same as today.</span>
											)}
										</CardContent>
									</CardRoot>
									<CardRoot variant='secondary'>
										<CardHeader className='gap-3'>
											<div className='flex size-10 items-center justify-center rounded-xl bg-success/10 text-success'>
												<IconGift aria-hidden='true' size={20} />
											</div>
											<div>
												<CardDescription>Free time before the first charge</CardDescription>
												<CardTitle>{view.offer.trialDays} days</CardTitle>
											</div>
										</CardHeader>
										<CardContent className='text-sm text-muted'>{view.offer.bonusDays ? `${view.offer.remainingDays} days you already paid for, plus ${view.offer.bonusDays} bonus days.` : view.offer.remainingDays ? "The days you already paid for." : "Your payment is overdue, so there are no paid days left to carry over."}</CardContent>
									</CardRoot>
									<CardRoot variant='secondary'>
										<CardHeader className='gap-3'>
											<div className='flex size-10 items-center justify-center rounded-xl bg-warning/10 text-warning'>
												<IconCalendarDollar aria-hidden='true' size={20} />
											</div>
											<div>
												<CardDescription>First charge</CardDescription>
												<CardTitle>
													<LocalizedDate value={view.offer.firstChargeAt} />
												</CardTitle>
											</div>
										</CardHeader>
										<CardContent className='text-sm text-muted'>
											{view.offer.stripePeriodEnd && view.offer.stripeAction !== "cancel_now" ? (
												<>
													Your old subscription stops renewing and ends <LocalizedDate value={view.offer.stripePeriodEnd} />.
												</>
											) : (
												"Your old subscription is closed when you move, so it can't charge you again."
											)}
										</CardContent>
									</CardRoot>
								</div>

								<CardRoot>
									<CardHeader>
										<CardTitle>Enter your payment details once</CardTitle>
										<CardDescription>Your card can&apos;t be moved for you. The new checkout verifies it without charging anything today.</CardDescription>
									</CardHeader>
									<CardContent className='flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between'>
										<ul className='list-inside list-disc text-sm text-muted'>
											<li>You keep Pro the whole time.</li>
											<li>
												Nothing is charged until <LocalizedDate value={view.offer.firstChargeAt} />.
											</li>
											{view.cutoffAt ? (
												<li>
													Move before <LocalizedDate value={view.cutoffAt} /> to keep this offer.
												</li>
											) : null}
										</ul>
										<MigrationAction label={view.stage === "checkout_open" ? "Continue to checkout" : "Move my subscription"} isDisabled={Boolean(view.offer.blockedUntil)} />
									</CardContent>
									{view.offer.blockedUntil ? (
										<CardContent>
											<AlertRoot status='warning'>
												<AlertContent>
													<AlertDescription>
														Your subscription renews in the next two days. To avoid a double charge, you can move it after <LocalizedDate value={view.offer.blockedUntil} showTime />.
													</AlertDescription>
												</AlertContent>
											</AlertRoot>
										</CardContent>
									) : null}
								</CardRoot>
							</>
						) : view.ineligibleReason ? (
							<Ineligible reason={view.ineligibleReason} />
						) : null}
					</>
				)}
			</div>
		</DashboardNavbar>
	);
}
