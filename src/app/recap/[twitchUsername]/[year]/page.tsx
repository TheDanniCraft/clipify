import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicClipped from "@components/clipped/publicClipped";
import { decodeCreatorUsername } from "@lib/creatorPage";
import { readPublicCreator, readSavedRecap } from "@/server/clipped";

type Props = { params: Promise<{ twitchUsername: string; year: string }> };

const load = cache(async (username: string, year: number) => {
	const creator = await readPublicCreator(decodeCreatorUsername(username));
	const recap = creator?.years.includes(year) ? await readSavedRecap(creator.id, year) : null;
	return creator && recap ? { recap, username: creator.username, years: creator.years } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { twitchUsername, year } = await params;
	const found = await load(twitchUsername, Number(year));
	return found ? { title: `${found.recap.creator.name}, Clipped ${found.recap.year} | Clipify`, robots: { index: false } } : {};
}

export default async function PublicRecapPage({ params }: Props) {
	const { twitchUsername, year } = await params;
	const found = await load(twitchUsername, Number(year));
	if (!found) notFound();
	return <PublicClipped {...found} />;
}
