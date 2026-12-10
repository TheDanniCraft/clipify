import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SampleClipped } from "@components/clipped/clippedExperience";
import { buildClippedRecap, CLIPPED_YEAR } from "@lib/clipped/recap";
import { createSampleClips, sampleAvatars, SAMPLE_CREATOR, SAMPLE_GAMES, SAMPLE_TIME_ZONE } from "@lib/clipped/sample";

export const metadata: Metadata = { title: "Clipped sample | Clipify", robots: { index: false } };

/** Local development only: the full recap with an invented channel. `?size=large` makes it 25 times busier, `?size=small` keeps 1 clip in 25. */
export default async function ClippedDemoPage({ searchParams }: { searchParams: Promise<{ size?: string }> }) {
	if (process.env.NODE_ENV === "production") notFound();
	const { size } = await searchParams;
	const clips = createSampleClips(CLIPPED_YEAR, size === "large" ? 25 : 1).filter((_, index) => size !== "small" || index % 25 === 0);
	return <SampleClipped recap={{ ...buildClippedRecap({ clips, creator: SAMPLE_CREATOR, timeZone: SAMPLE_TIME_ZONE, year: CLIPPED_YEAR, games: SAMPLE_GAMES }), avatars: sampleAvatars(clips) }} />;
}
