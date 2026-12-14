import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { decodeCreatorUsername } from "@lib/creatorPage";
import { readPublicCreator } from "@/server/clipped";

export const metadata: Metadata = { robots: { index: false } };

/** The address without a year leads to the newest public recap. */
export default async function LatestRecapPage({ params }: { params: Promise<{ twitchUsername: string }> }) {
	const username = decodeCreatorUsername((await params).twitchUsername);
	const creator = await readPublicCreator(username);
	if (!creator?.years.length) notFound();
	redirect(`/recap/${encodeURIComponent(username)}/${creator.years[0]}`);
}
