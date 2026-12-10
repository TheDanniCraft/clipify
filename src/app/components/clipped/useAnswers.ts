import { useCallback, useState } from "react";
import type { ClippedRecap, RoleKey } from "@lib/clipped/types";

/** The option picked for each award. Empty when someone went straight to the results. */
export type Answers = Partial<Record<RoleKey, string>>;

/**
 * Answers count once: this browser remembers them, so the results stay open on every later visit.
 * The sample forgets them, so it can be played again.
 */
export function useAnswers(recap: ClippedRecap, isSample: boolean) {
	const key = `clipped-answers:${recap.creator.id}:${recap.year}`;
	const [answers, setAnswers] = useState<Answers | null>(() => {
		if (isSample) return null;
		try {
			return JSON.parse(localStorage.getItem(key) ?? "null") as Answers | null;
		} catch {
			return null;
		}
	});
	const lockIn = useCallback(
		(next: Answers) => {
			setAnswers(next);
			if (isSample) return;
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {
				// Without storage the answers count until the page closes.
			}
		},
		[key, isSample],
	);
	const voteAgain = useCallback(() => setAnswers(null), []);
	return [answers, lockIn, voteAgain] as const;
}
