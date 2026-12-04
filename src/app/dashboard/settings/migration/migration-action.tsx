"use client";

import { useState } from "react";
import { Alert, Button } from "@heroui/react";
import LocalizedDate from "@components/localizedDate";
import { startMigration } from "@actions/billingMigration";

const MESSAGES: Record<string, string> = {
	NOT_ELIGIBLE: "Your subscription can't be moved automatically. Contact us and we'll sort it out with you.",
	ALREADY_MIGRATED: "Your subscription has already moved. Refresh the page to see its status.",
	CHECKOUT_FAILED: "The checkout couldn't be opened. Please try again in a moment.",
	RATE_LIMITED: "Too many attempts. Please wait a few minutes and try again.",
	UNAUTHORIZED: "Please sign in again to continue.",
};

export default function MigrationAction({ label, isDisabled }: { label: string; isDisabled?: boolean }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<{ message: string; retryAt?: string } | null>(null);

	async function start(attempt = 0): Promise<void> {
		setPending(true);
		setError(null);
		try {
			const result = await startMigration();
			if (result.ok) {
				window.location.assign(result.url);
				return;
			}
			if (result.code === "IN_PROGRESS" && attempt < 5) {
				// Another tab or a double click is creating the checkout; wait for it instead of creating a second one.
				await new Promise((resolve) => setTimeout(resolve, 1500));
				return start(attempt + 1);
			}
			if (result.code === "RENEWAL_TOO_SOON") {
				setError({ message: "Your current subscription renews in the next two days. To avoid a double charge, you can move it right after the renewal.", retryAt: "retryAt" in result ? result.retryAt : undefined });
				return;
			}
			setError({ message: MESSAGES[result.code] ?? MESSAGES.CHECKOUT_FAILED });
		} catch {
			setError({ message: MESSAGES.CHECKOUT_FAILED });
		} finally {
			setPending(false);
		}
	}

	return (
		<div className='flex flex-col items-stretch gap-3 sm:items-end'>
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
			<Button variant='primary' isPending={pending} isDisabled={isDisabled} onPress={() => void start()}>
				{label}
			</Button>
		</div>
	);
}
