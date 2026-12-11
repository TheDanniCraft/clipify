"use client";
import { useCallback } from "react";
import dynamic from "next/dynamic";
import { getCreatorClipPlayback } from "@actions/creatorPage";
import type { ClippedRecap } from "@lib/clipped/types";
import RecapLoading from "./recapLoading";

const RecapViewer = dynamic(() => import("./recapViewer"), { ssr: false, loading: RecapLoading });

/**
 * A recap its creator made public, for anyone who opens the link. `username` is the current
 * one, because the saved recap may carry an older name.
 */
export default function PublicClipped({ recap, username, years }: { recap: ClippedRecap; username: string; years: number[] }) {
	const resolveClip = useCallback(async (clipId: string) => (await getCreatorClipPlayback(username, clipId, true))?.playbackUrl ?? null, [username]);
	return <RecapViewer recap={recap} resolveClip={resolveClip} home='/' years={years.map((year) => ({ year, href: `/recap/${encodeURIComponent(username)}/${year}` }))} />;
}
