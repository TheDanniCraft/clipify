import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { validateAuth } from "@actions/auth";
import ClippedExperience from "@components/clipped/clippedExperience";

export const metadata: Metadata = { title: "Clipped 2026 | Clipify", robots: { index: false } };

export default async function RecapPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
	const [user, { year }] = await Promise.all([validateAuth(), searchParams]);
	if (!user) redirect(`/login?returnUrl=${encodeURIComponent(Number(year) ? `/recap?year=${Number(year)}` : "/recap")}`);
	return <ClippedExperience key={`${user.id}-${year}`} creatorId={user.id} year={Number(year) || undefined} />;
}
