import { useCallback, useState } from "react";
import type { Answers, ClippedRecap } from "@lib/clipped/types";

/** The creator's votes live in their account. `save` returns the votes that count, or null when that failed. */
export type AccountVotes = { votes: Answers | null; save: (votes: Answers) => Promise<Answers | null> };

/**
 * Answers count once. The creator's are saved in their account, so they are the same on every device.
 * Visitors of a public recap play for themselves, and only their browser remembers it.
 * The sample forgets them, so it can be played again.
 */
export function useAnswers(recap: ClippedRecap, isSample: boolean, account?: AccountVotes) {
	const key = `clipped-answers:${recap.creator.id}:${recap.year}`;
	const [answers, setAnswers] = useState<Answers | null>(() => {
		if (isSample) return null;
		if (account) return account.votes;
		try {
			return JSON.parse(localStorage.getItem(key) ?? "null") as Answers | null;
		} catch {
			return null;
		}
	});
	/** False when the votes could not be saved. Then they stay open. */
	const lockIn = useCallback(
		async (next: Answers) => {
			if (account && !isSample) {
				const counted = await account.save(next).catch(() => null);
				if (counted) setAnswers(counted);
				return counted !== null;
			}
			setAnswers(next);
			if (isSample) return true;
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {
				// Without storage the answers count until the page closes.
			}
			return true;
		},
		[key, isSample, account],
	);
	const voteAgain = useCallback(() => setAnswers(null), []);
	return [answers, lockIn, voteAgain] as const;
}
