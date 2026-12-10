"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { Button, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { getClippedRecap, lockInVotes, setRecapPublic } from "@actions/clipped";
import { getCreatorClipPreview } from "@actions/creatorLibrary";
import type { Answers, ClippedRecap } from "@lib/clipped/types";
import RecapLoading, { RecapScreen } from "./recapLoading";

// Numbers, times and the opening card depend on the browser's locale and URL hash.
const RecapViewer = dynamic(() => import("./recapViewer"), { ssr: false, loading: RecapLoading });

const publicAddress = (recap: ClippedRecap) => `https://clipify.us/recap/${encodeURIComponent(recap.creator.name.toLowerCase())}/${recap.year}`;

const sampleClip = async () => "/clipped/sample-clip.mp4";
export function SampleClipped({ recap }: { recap: ClippedRecap }) {
	const [isPublic, setIsPublic] = useState(false);
	const sharing = {
		isPublic,
		url: publicAddress(recap),
		setPublic: async (value: boolean) => {
			setIsPublic(value);
			return true;
		},
	};
	return <RecapViewer recap={recap} resolveClip={sampleClip} sharing={sharing} home='/' years={[{ year: recap.year, href: "/recap-demo" }]} isSample />;
}

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; recap: ClippedRecap; complete: boolean; isPublic: boolean; years: number[]; canVote: boolean; votes: Answers | null };

export default function ClippedExperience({ creatorId, year }: { creatorId: string; year?: number }) {
	const [state, setState] = useState<State>({ status: "loading" });
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let current = true;
		getClippedRecap({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, year })
			.then((result) => {
				if (current) setState(result.ok ? { status: "ready", recap: result.recap, complete: result.complete, isPublic: result.isPublic, years: result.years, canVote: result.canVote, votes: result.votes } : { status: "failed" });
			})
			.catch(() => {
				if (current) setState({ status: "failed" });
			});
		return () => {
			current = false;
		};
	}, [attempt, year]);
	const resolveClip = useCallback(async (clipId: string) => (await getCreatorClipPreview({ creatorId, clipId }))?.playbackUrl ?? null, [creatorId]);
	const ready = state.status === "ready" ? state : null;
	const recapYear = ready?.recap.year;
	const canVote = ready?.canVote;
	const savedVotes = ready?.votes;
	const account = useMemo(
		() => ({
			votes: savedVotes ?? null,
			save: async (votes: Answers) => {
				// An admin who views the account can look at the results without voting for the creator.
				if (!canVote || recapYear === undefined) return votes;
				const result = await lockInVotes({ year: recapYear, votes });
				return result.ok ? result.votes : null;
			},
		}),
		[savedVotes, canVote, recapYear],
	);

	if (state.status === "loading") return <RecapLoading />;
	if (state.status === "failed")
		return (
			<RecapScreen>
				<h1 className='text-3xl font-bold'>Your recap didn&apos;t load</h1>
				<p className='max-w-md text-muted'>Your clips are safe. Try loading the recap again.</p>
				<Button
					onPress={() => {
						setState({ status: "loading" });
						setAttempt(attempt + 1);
					}}
				>
					Try again
				</Button>
			</RecapScreen>
		);
	if (!state.recap.cards.length)
		return (
			<RecapScreen>
				<Image src='/clippy/Clippy.svg' alt='Clippy' width={320} height={320} loading='eager' className='size-48 md:size-64' />
				<h1 className='text-balance text-4xl font-bold tracking-tight md:text-5xl'>{state.complete ? `No clips to look back on in ${state.recap.year}` : "Clippy is still collecting your clips"}</h1>
				<p className='max-w-lg text-pretty text-lg text-muted'>{state.complete ? `Get your chat clipping! Every clip from now on counts for Clipped ${state.recap.year + 1}. See you next December.` : "Come back in a bit. Your recap starts once your whole year is in."}</p>
				<Link href='/dashboard' className={buttonVariants({ size: "lg" })}>
					Back to dashboard
				</Link>
			</RecapScreen>
		);
	const sharing = {
		isPublic: state.isPublic,
		url: publicAddress(state.recap),
		setPublic: async (isPublic: boolean) => {
			const result = await setRecapPublic({ isPublic, timeZone: state.recap.timeZone, year: state.recap.year });
			if (result.ok) setState({ ...state, isPublic });
			return result.ok;
		},
	};
	return <RecapViewer recap={state.recap} resolveClip={resolveClip} sharing={sharing} account={account} home='/dashboard' years={state.years.map((item) => ({ year: item, href: `/recap?year=${item}` }))} />;
}
