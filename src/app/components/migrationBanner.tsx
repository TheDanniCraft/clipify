"use client";

import { usePathname } from "next/navigation";
import { Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowsExchange } from "@tabler/icons-react";
import LocalizedDate from "@components/localizedDate";
import { migrationNoticeTone, type MigrationNotice } from "@lib/billingNotice";

const MIGRATION_PATH = "/dashboard/settings/migration";
const TONES = {
	accent: { strip: "border-separator bg-surface", icon: "bg-accent/10 text-accent" },
	warning: { strip: "border-warning/30 bg-warning/10", icon: "bg-warning/15 text-warning" },
	danger: { strip: "border-danger/30 bg-danger/10", icon: "bg-danger/15 text-danger" },
} as const;

/** Persistent strip for Stripe subscribers. It has no close button on purpose: the old subscription stops renewing at the cutoff. */
export default function MigrationBanner({ notice }: { notice: MigrationNotice }) {
	const pathname = usePathname();
	if (pathname?.startsWith(MIGRATION_PATH)) return null;
	const tone = TONES[migrationNoticeTone(notice)];
	const urgent = notice.daysLeft !== null && notice.daysLeft <= 3;
	const title = notice.cutoffAt && urgent ? (notice.daysLeft === 0 ? "Last day to move your Pro subscription" : `Move your Pro subscription within ${notice.daysLeft} ${notice.daysLeft === 1 ? "day" : "days"}`) : "Move your Pro subscription to keep Pro";
	return (
		<div data-testid='migration-banner' role='region' aria-label='Payment provider change' className={`w-full border-b ${tone.strip}`}>
			<div className='mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center lg:px-8'>
				<div className='flex min-w-0 flex-1 items-start gap-3 sm:items-center'>
					<span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${tone.icon}`}>
						<IconArrowsExchange aria-hidden='true' size={18} />
					</span>
					<div className='min-w-0'>
						<p className='text-sm font-semibold'>{title}</p>
						<p className='text-sm text-muted'>
							{notice.legacyPrice ? `Keep your current price and get ${notice.bonusDays} extra days of Pro for free.` : "Enter your card once on the new checkout to keep Pro."}
							{notice.cutoffAt ? (
								<>
									{" "}
									Your current subscription stops renewing on <LocalizedDate value={notice.cutoffAt} />.
								</>
							) : null}
						</p>
					</div>
				</div>
				<Link href={MIGRATION_PATH} className={buttonVariants({ variant: urgent ? "danger" : "primary", size: "sm", className: "shrink-0 self-start sm:self-center" })}>
					Move subscription
				</Link>
			</div>
		</div>
	);
}
