import { useCallback, useState } from "react";
import type { Answers, ClippedRecap } from "@lib/clipped/types";

/** The creator's votes live in their account. `save` returns the votes that count, or null when that failed. */
export type AccountVotes = { votes: Answers | null; save: (votes: Answers) => Promise<Answers | null> };

/**
 * Answers count once. The creator's are saved in their account, so they are the same on every device.
 * Visitors of a public recap play for themselves, and only their browser remembers it.
 */
export function useAnswers(recap: ClippedRecap, account?: AccountVotes) {
	const key = `clipped-answers:${recap.creator.id}:${recap.year}`;
	const [answers, setAnswers] = useState<Answers | null>(() => {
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
			if (account) {
				const counted = await account.save(next).catch(() => null);
				if (counted) setAnswers(counted);
				return counted !== null;
			}
			setAnswers(next);
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {
				// Without storage the answers count until the page closes.
			}
			return true;
		},
		[key, account],
	);
	return [answers, lockIn] as const;
}

/** Votes that are not locked in yet. They outlive a reload, which a page needs when Clipify was updated while it was open. */
export function useDraft(key: string) {
	const [draft, setDraft] = useState<Answers>(() => {
		try {
			return (JSON.parse(sessionStorage.getItem(key) ?? "null") as Answers | null) ?? {};
		} catch {
			return {};
		}
	});
	const save = useCallback(
		(next: Answers) => {
			setDraft(next);
			try {
				sessionStorage.setItem(key, JSON.stringify(next));
			} catch {
				// Without storage the votes last until the page closes.
			}
		},
		[key],
	);
	return [draft, save] as const;
}
