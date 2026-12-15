"use client";

import LocalizedDate from "@components/localizedDate";
import { generateCheckout, getBillingOverview, getBillingProductOptions, getPortalLink, scheduleProductCancellation } from "@actions/subscription";
import type { BillingCycle, BillingOverview, BillingProductOption } from "@actions/subscription";
import PaymentRecoveryButton from "@components/paymentRecoveryButton";
import ConfirmModal from "@components/confirmModal";
import SubscriptionChangeSummary from "./subscription-change-summary";
import { BillingProduct, type AuthenticatedUser } from "@types";
import UpgradeModal from "@components/upgradeModal";
import { trackPaywallEvent } from "@lib/paywallTracking";
import { trackProductEvent } from "@lib/analytics";
import { Button, Card, Checkbox, Chip, Spinner, Tabs, useOverlayState } from "@heroui/react";
import { IconCreditCardFilled } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { notify as addToast } from "@lib/toast";
import TiersComponent from "@components/Pricing";
import type { RuntimePricing } from "@components/Pricing/pricing-types";

function productAccessLabel(product: BillingOverview["products"][number]) {
	if (!product.currentPeriodEnd) return "Included";
	return (
		<>
			{product.source === "billing" ? (product.cancelAtPeriodEnd ? "Ends" : "Renews") : product.grantSource === "reverse_trial" ? "Included until" : "Available until"} <LocalizedDate value={product.currentPeriodEnd} />
		</>
	);
}

export default function BillingPanel({ user }: { user: AuthenticatedUser }) {
	const [overview, setOverview] = useState<BillingOverview | null>(null);
	const [options, setOptions] = useState<BillingProductOption[]>([]);
	const [loading, setLoading] = useState(true);
	const [paymentResolved, setPaymentResolved] = useState(false);
	const [selectedProducts, setSelectedProducts] = useState<Map<BillingProduct, BillingCycle>>(new Map());
	const { isOpen: confirmOpen, open: openConfirm, setOpen: setConfirmOpen } = useOverlayState();
	const { isOpen: keepProOpen, open: openKeepPro, setOpen: setKeepProOpen } = useOverlayState();
	const trialPlan = overview?.products.find((product) => product.key === BillingProduct.Pro && product.source === "grant" && product.grantSource === "reverse_trial");
	const playedClips = overview?.trialRetention?.playedClips ?? false;
	const feature = playedClips && overview?.trialRetention?.customizedOverlay ? "theme_studio" : "trial_active";
	const trackedTrial = useRef<string | null>(null);
	useEffect(() => {
		if (!trialPlan || trackedTrial.current === user.id) return;
		trackedTrial.current = user.id;
		trackProductEvent("keep_pro_shown", { source: "billing_trial", feature, played_clips: playedClips });
	}, [feature, playedClips, trialPlan, user.id]);

	useEffect(() => {
		let cancelled = false;
		void Promise.resolve().then(async () => {
			setLoading(true);
			try {
				const [nextOverview, optionsResult] = await Promise.all([getBillingOverview(), getBillingProductOptions(BillingProduct.Pro).catch(() => null)]);
				if (cancelled) return;
				setOverview(nextOverview);
				setOptions(optionsResult?.options ?? []);
				if (!optionsResult) addToast({ title: "Could not load plan options", description: "Refresh to try again.", color: "danger" });
				setSelectedProducts(new Map(nextOverview.products.filter((product) => !product.cancelAtPeriodEnd && product.grantSource !== "reverse_trial").map((product) => [product.key, product.billingInterval ?? optionsResult?.preferredBillingCycle ?? "yearly"] as [BillingProduct, BillingCycle])));
			} catch {
				if (!cancelled) addToast({ title: "Error", description: "Failed to load billing information.", color: "danger" });
			} finally {
				if (!cancelled) setLoading(false);
			}
		});
		return () => {
			cancelled = true;
		};
	}, []);

	if (loading && !overview)
		return (
			<div className='flex items-center justify-center py-16'>
				<Spinner />
			</div>
		);

	const owned = new Set(overview?.products.filter((product) => product.grantSource !== "reverse_trial").map((product) => product.key) ?? []);
	const additions = options.filter((option) => selectedProducts.has(option.key) && !owned.has(option.key)).map((option) => ({ option, billingCycle: selectedProducts.get(option.key) ?? ("yearly" as BillingCycle) }));
	const removals = options.filter((option) => !selectedProducts.has(option.key) && owned.has(option.key));
	const reactivations = options.filter((option) => selectedProducts.has(option.key) && overview?.products.some((product) => product.key === option.key && product.cancelAtPeriodEnd));
	const hasChanges = additions.length > 0 || removals.some((option) => !overview?.products.some((product) => product.key === option.key && product.cancelAtPeriodEnd)) || reactivations.length > 0;
	const actualRemovals = removals.filter((option) => !overview?.products.some((product) => product.key === option.key && product.cancelAtPeriodEnd));
	const proPricing = options.find((option) => option.key === BillingProduct.Pro)?.prices;
	const pricing: RuntimePricing | null = proPricing ? { pro: proPricing } : null;
	const planProduct = overview?.products.find((product) => product.key === BillingProduct.Pro);
	const addOnProducts = overview?.products.filter((product) => product.key !== BillingProduct.Pro) ?? [];
	const planLabel = planProduct?.grantSource === "reverse_trial" ? "Pro trial" : (planProduct?.label ?? "Free");
	const accessLabel = planProduct ? productAccessLabel(planProduct) : "—";
	const paymentOverdue = overview?.paymentOverdue && !paymentResolved;

	return (
		<div className='mt-4 space-y-4'>
			<Card>
				<Card.Header>
					<p className='text-xl font-semibold'>Billing</p>
					<p className='text-sm text-muted'>Manage your Clipify plan, add-ons, and subscription status.</p>
				</Card.Header>
				<Card.Content className='space-y-6'>
					<Card variant='secondary'>
						<Card.Header className='flex w-full flex-col items-start gap-3 text-left sm:flex-row sm:items-center sm:justify-between'>
							<div>
								<p className='text-lg font-semibold'>Current plan</p>
								<p className='text-sm text-muted'>Manage your plan, add-ons, and billing status.</p>
							</div>
							{paymentOverdue ? (
								<PaymentRecoveryButton onResolved={() => setPaymentResolved(true)} />
							) : trialPlan ? (
								<Button
									variant='primary'
									onPress={() => {
										trackProductEvent("keep_pro_clicked", { source: "billing_trial", feature, played_clips: playedClips });
										trackPaywallEvent("paywall_cta_click", { source: "billing_trial", feature, target_plan: "pro" });
										openKeepPro();
									}}
								>
									Keep Pro
								</Button>
							) : (
								overview?.canManageInApp && (
									<Button
										variant='secondary'
										onPress={async () => {
											const link = await getPortalLink();
											if (typeof link === "string" && link) window.location.href = link;
										}}
									>
										<IconCreditCardFilled />
										Manage billing
									</Button>
								)
							)}
						</Card.Header>
						<Card.Content className='grid gap-4 sm:grid-cols-3'>
							<div>
								<p className='text-xs text-muted'>Status</p>
								<Chip className='mt-1 capitalize' color={paymentOverdue ? "danger" : overview?.status === "active" ? "success" : "default"} variant='soft'>
									{paymentOverdue ? "Payment overdue" : paymentResolved ? "No payment due" : (overview?.status ?? "Inactive")}
								</Chip>
							</div>
							<div>
								<p className='text-xs text-muted'>Plan</p>
								<Chip className='mt-1' color={planProduct ? "accent" : "default"} variant='soft'>
									{planLabel}
								</Chip>
							</div>
							<div>
								<p className='text-xs text-muted'>Access until</p>
								<p className='font-semibold'>{accessLabel}</p>
							</div>
							{addOnProducts.map((product) => (
								<div key={product.key} className='grid gap-4 sm:col-span-3 sm:grid-cols-3'>
									<div>
										<p className='text-xs text-muted'>Add-on</p>
										<p className='font-semibold'>{product.label}</p>
									</div>
									<div className='sm:col-start-3'>
										<p className='text-xs text-muted'>Access</p>
										<p className='font-semibold'>{productAccessLabel(product)}</p>
									</div>
								</div>
							))}
							{trialPlan && <p className='text-sm text-muted sm:col-span-3'>{feature === "theme_studio" ? "Keep your custom overlay style with Pro when your trial ends." : "Choose a paid plan to keep Pro. Your trial ends automatically without a charge."}</p>}
						</Card.Content>
					</Card>

					{!trialPlan && (
						<Card>
							<Card.Header>
								<p className='text-lg font-semibold'>Your plan</p>
								<p className='text-sm text-muted'>Select the products you want, then save your subscription changes.</p>
							</Card.Header>
							<Card.Content className='space-y-3'>
								{options.map((option) => {
									const product = overview?.products.find((entry) => entry.key === option.key);
									const checked = selectedProducts.has(option.key);
									const locked = option.owned && product?.source === "grant";
									const cycle = selectedProducts.get(option.key) ?? product?.billingInterval ?? "yearly";
									const canceling = Boolean(product?.cancelAtPeriodEnd);
									return (
										<div key={option.key} className='flex flex-wrap items-center justify-between gap-3 rounded-xl border border-default/60 bg-surface-secondary p-4'>
											<div className='flex items-center gap-3'>
												<Checkbox
													aria-label={option.label}
													isSelected={checked}
													isDisabled={locked}
													onChange={(selected) =>
														setSelectedProducts((previous) => {
															const next = new Map(previous);
															if (selected) next.set(option.key, cycle);
															else next.delete(option.key);
															return next;
														})
													}
												>
													<Checkbox.Content>
														<Checkbox.Control>
															<Checkbox.Indicator />
														</Checkbox.Control>
														<div>
															<p className='font-medium'>{option.label}</p>
															<p className='text-xs text-muted'>{locked ? "Included access" : option.description}</p>
														</div>
													</Checkbox.Content>
												</Checkbox>
											</div>
											<div className='flex items-center gap-3'>
												{option.owned ? (
													<Chip color={canceling ? "warning" : "success"} variant='soft'>
														{product ? productAccessLabel(product) : "Included"}
													</Chip>
												) : (
													<Tabs
														selectedKey={cycle}
														onSelectionChange={(key) =>
															setSelectedProducts((previous) => {
																const next = new Map(previous);
																if (checked) next.set(option.key, String(key) as BillingCycle);
																return next;
															})
														}
														className='w-fit'
													>
														<Tabs.ListContainer>
															<Tabs.List aria-label={`${option.label} billing frequency`}>
																<Tabs.Tab id='monthly'>
																	Monthly
																	<Tabs.Indicator />
																</Tabs.Tab>
																<Tabs.Tab id='yearly'>
																	Yearly
																	<Tabs.Indicator />
																</Tabs.Tab>
															</Tabs.List>
														</Tabs.ListContainer>
													</Tabs>
												)}{" "}
												{!option.owned && <span className='text-sm font-medium'>{option.prices[cycle].formatted}</span>}
											</div>
										</div>
									);
								})}
								<div className='flex justify-end border-t border-default/60 pt-4'>
									<Button variant='primary' isDisabled={!hasChanges} onPress={openConfirm}>
										Save changes
									</Button>
								</div>
							</Card.Content>
						</Card>
					)}
					<ConfirmModal
						isOpen={confirmOpen}
						onOpenChange={setConfirmOpen}
						title='Review subscription changes'
						content={<SubscriptionChangeSummary additions={additions.map((addition) => ({ label: addition.option.label, billingCycle: addition.billingCycle, price: addition.option.prices[addition.billingCycle].formatted }))} removals={actualRemovals.map((option) => ({ label: option.label, currentPeriodEnd: overview?.products.find((product) => product.key === option.key)?.currentPeriodEnd ?? null }))} reactivations={reactivations.map((option) => ({ label: option.label }))} />}
						confirmVariant='primary'
						cancelVariant='secondary'
						confirmLabel={additions.length ? "Continue to checkout" : "Save changes"}
						cancelLabel='Keep current plan'
						onConfirm={async () => {
							setConfirmOpen(false);
							if (additions.length) {
								const link = await generateCheckout(
									additions.map((addition) => ({ product: addition.option.key, billingCycle: addition.billingCycle })),
									"yearly",
									"/dashboard/settings",
									"upgrade_modal",
								);
								if (typeof link === "string" && link) window.location.href = link;
								else if (link && typeof link === "object" && link.code === "EMAIL_CONFIRMATION_REQUIRED") window.location.href = "/dashboard/settings/security?confirmEmail=billing";
								else if (link && typeof link === "object") addToast({ title: "Could not open checkout", description: link.error, color: "danger" });
								return;
							}
							try {
								for (const { key, cancel } of [...actualRemovals.map(({ key }) => ({ key, cancel: true })), ...reactivations.map(({ key }) => ({ key, cancel: false }))]) {
									const result = await scheduleProductCancellation(key, cancel);
									if (!result.success) {
										addToast({ title: "Could not save changes", description: result.error, color: "danger" });
										return;
									}
								}
							} catch {
								addToast({ title: "Could not save changes", description: "Your subscription wasn't changed. Please try again.", color: "danger" });
								return;
							}
							setOverview((previous) => (previous ? { ...previous, cancelAtPeriodEnd: false, products: previous.products.map((product) => (actualRemovals.some((option) => option.key === product.key) ? { ...product, cancelAtPeriodEnd: true } : reactivations.some((option) => option.key === product.key) ? { ...product, cancelAtPeriodEnd: false } : product)) } : previous));
							setSelectedProducts((previous) => {
								const next = new Map(previous);
								for (const product of actualRemovals) next.delete(product.key);
								for (const product of reactivations) next.set(product.key, overview?.products.find((entry) => entry.key === product.key)?.billingInterval ?? "yearly");
								return next;
							});
							addToast({ title: "Changes saved", description: "Your subscription changes were applied.", color: "success" });
						}}
					/>
				</Card.Content>
			</Card>
			{trialPlan && <UpgradeModal isOpen={keepProOpen} onOpenChange={setKeepProOpen} user={user} title='Keep Pro' source='billing_trial' feature={feature} returnUrl='/dashboard/settings?tab=billing' />}
			<Card>
				<Card.Header>
					<p className='text-xl font-semibold'>Compare plans</p>
					<p className='text-sm text-muted'>See the main differences between Free and Pro, or open the full pricing page for every detail.</p>
				</Card.Header>
				<Card.Content>
					<TiersComponent context='dashboard' pricing={pricing} showPlanActions={false} showRunner={false} />
				</Card.Content>
			</Card>
		</div>
	);
}
