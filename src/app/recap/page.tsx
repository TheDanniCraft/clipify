import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import { Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import ClippedExperience from "@components/clipped/clippedExperience";
import { RecapScreen } from "@components/clipped/recapLoading";
import { ownsCreator } from "@/auth/creator-ownership";
import { readPublicYears } from "@/server/clipped";

export const metadata: Metadata = { title: "Clipped 2026 | Clipify", robots: { index: false } };

export default async function RecapPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
	const [user, { year }] = await Promise.all([validateAuth(), searchParams]);
	if (!user) redirect(`/login?returnUrl=${encodeURIComponent(Number(year) ? `/recap?year=${Number(year)}` : "/recap")}`);
	if (!user.adminView && !(await ownsCreator(user.id))) {
		if ((await readPublicYears(user.id)).length) redirect(`/recap/${encodeURIComponent(user.username)}`);
		return (
			<RecapScreen>
				<h1 className='text-balance text-3xl font-bold'>{user.username}&apos;s recap is still private</h1>
				<p className='max-w-md text-pretty text-muted'>You can watch it here once they make it public.</p>
				<Link href='/dashboard' className={buttonVariants({ size: "lg" })}>
					Back to dashboard
				</Link>
			</RecapScreen>
		);
	}
	return <ClippedExperience key={`${user.id}-${year}`} creatorId={user.id} year={Number(year) || undefined} />;
}
