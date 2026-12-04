"use client";

import { Alert, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import LocalizedDate from "@components/localizedDate";
import { migrationNoticeTone, type MigrationNotice } from "@lib/billingNotice";

/** Persistent banner for Stripe subscribers. It has no close button on purpose: the old subscription stops renewing at the cutoff. */
export default function MigrationBanner({ notice }: { notice: MigrationNotice }) {
	const tone = migrationNoticeTone(notice);
	const urgent = notice.daysLeft !== null && notice.daysLeft <= 3;
	const title = notice.cutoffAt ? (urgent ? (notice.daysLeft === 0 ? "Last day to move your Pro subscription" : `Move your Pro subscription within ${notice.daysLeft} ${notice.daysLeft === 1 ? "day" : "days"}`) : "Move your Pro subscription to keep Pro") : "Move your Pro subscription to keep Pro";
	return (
		<Alert status={tone} className='mb-4' data-testid='migration-banner' role='region' aria-label='Payment provider change'>
			<Alert.Indicator />
			<Alert.Content className='flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
				<div className='min-w-0'>
					<Alert.Title>{title}</Alert.Title>
					<Alert.Description>
						We&apos;re changing payment providers. Enter your payment details once on the new checkout{notice.legacyPrice ? `, keep your current price, and get ${notice.bonusDays} extra days of Pro for free` : " to keep Pro after your paid time ends"}.
						{notice.cutoffAt ? (
							<>
								{" "}
								Your current subscription stops renewing on <LocalizedDate value={notice.cutoffAt} />.
							</>
						) : null}
					</Alert.Description>
				</div>
				<Link href='/dashboard/settings/migration' className={buttonVariants({ variant: urgent ? "danger" : "primary", size: "sm", className: "shrink-0 self-start sm:self-center" })}>
					Move subscription
				</Link>
			</Alert.Content>
		</Alert>
	);
}
