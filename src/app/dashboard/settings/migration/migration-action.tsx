"use client";

import { useState } from "react";
import { Alert, Button, Chip, Modal } from "@heroui/react";
import LocalizedDate from "@components/localizedDate";
import { startMigration } from "@actions/billingMigration";

const MESSAGES: Record<string, string> = {
	NOT_ELIGIBLE: "Your subscription can't be moved automatically. Contact us and we'll sort it out with you.",
	ALREADY_MIGRATED: "Your subscription has already moved. Refresh the page to see its status.",
	CHECKOUT_FAILED: "The checkout couldn't be opened. Please try again in a moment.",
	RATE_LIMITED: "Too many attempts. Please wait a few minutes and try again.",
	UNAUTHORIZED: "Please sign in again to continue.",
};

type Cycle = "monthly" | "yearly";

/** Shown to monthly subscribers before checkout: one short question, then straight on to the checkout. */
export type YearlyUpsell = { yearlyPrice: string; saving: string; percent: number };

export default function MigrationAction({ label, isDisabled, fullWidth, cycle, yearlyUpsell }: { label: string; isDisabled?: boolean; fullWidth?: boolean; cycle?: Cycle; yearlyUpsell?: YearlyUpsell | null }) {
	const [pending, setPending] = useState<Cycle | "any" | null>(null);
	const [upsellOpen, setUpsellOpen] = useState(false);
	const [error, setError] = useState<{ message: string; retryAt?: string } | null>(null);

	async function start(chosen: Cycle | undefined = cycle, attempt = 0): Promise<void> {
		setPending(chosen ?? "any");
		setError(null);
		try {
			const result = await startMigration(chosen);
			if (result.ok) {
				window.location.assign(result.url);
				return;
			}
			if (result.code === "IN_PROGRESS" && attempt < 5) {
				// Another tab or a double click is creating the checkout; wait for it instead of creating a second one.
				await new Promise((resolve) => setTimeout(resolve, 1500));
				return start(chosen, attempt + 1);
			}
			if (result.code === "RENEWAL_TOO_SOON") {
				setUpsellOpen(false);
				setError({ message: "Your current subscription renews in the next two days. To avoid a double charge, you can move it right after the renewal.", retryAt: "retryAt" in result ? result.retryAt : undefined });
				return;
			}
			setUpsellOpen(false);
			setError({ message: MESSAGES[result.code] ?? MESSAGES.CHECKOUT_FAILED });
		} catch {
			setUpsellOpen(false);
			setError({ message: MESSAGES.CHECKOUT_FAILED });
		} finally {
			setPending(null);
		}
	}

	return (
		<div className={fullWidth ? "flex flex-col items-stretch gap-3" : "flex flex-col items-stretch gap-3 sm:items-end"}>
			{error ? (
				<Alert status='danger' role='alert'>
					<Alert.Indicator />
					<Alert.Content>
						<Alert.Description>
							{error.message}
							{error.retryAt ? (
								<>
									{" "}
									Try again after <LocalizedDate value={error.retryAt} showTime />.
								</>
							) : null}
						</Alert.Description>
					</Alert.Content>
				</Alert>
			) : null}
			<Button variant='primary' size={fullWidth ? "lg" : "md"} fullWidth={fullWidth} isPending={pending !== null && !upsellOpen} isDisabled={isDisabled} onPress={() => (yearlyUpsell ? setUpsellOpen(true) : void start())}>
				{label}
			</Button>
			{yearlyUpsell ? (
				<Modal.Backdrop isOpen={upsellOpen} onOpenChange={(open) => (pending ? undefined : setUpsellOpen(open))}>
					<Modal.Container size='sm' placement='center'>
						<Modal.Dialog aria-label='Switch to yearly'>
							<Modal.CloseTrigger isDisabled={pending !== null} />
							<Modal.Header>
								<Chip color='success' variant='soft' size='sm' className='self-start'>
									Save {yearlyUpsell.percent}%
								</Chip>
								<Modal.Heading className='mt-2 text-xl'>Save {yearlyUpsell.saving} a year with yearly?</Modal.Heading>
							</Modal.Header>
							<Modal.Body>
								<p className='text-sm text-muted'>Pay {yearlyUpsell.yearlyPrice} once a year instead of monthly. Your free days and your early supporter price stay the same.</p>
							</Modal.Body>
							<Modal.Footer className='flex-col items-stretch gap-2 sm:flex-row sm:justify-end'>
								<Button variant='secondary' isPending={pending === "monthly"} isDisabled={pending !== null} onPress={() => void start("monthly")}>
									Keep monthly
								</Button>
								<Button variant='primary' isPending={pending === "yearly"} isDisabled={pending !== null} onPress={() => void start("yearly")}>
									Switch to yearly
								</Button>
							</Modal.Footer>
						</Modal.Dialog>
					</Modal.Container>
				</Modal.Backdrop>
			) : null}
		</div>
	);
}
