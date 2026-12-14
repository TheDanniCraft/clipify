import { useEffect, useState, useSyncExternalStore } from "react";

const reducedMotion = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
	return useSyncExternalStore(
		(notify) => {
			const query = window.matchMedia(reducedMotion);
			query.addEventListener("change", notify);
			return () => query.removeEventListener("change", notify);
		},
		() => window.matchMedia(reducedMotion).matches,
		() => true,
	);
}

/**
 * Plays an animation once in JavaScript: counts from 0 to `steps`, one step every `interval` ms.
 * With reduced motion the finished state shows immediately.
 */
export function usePlayback(steps: number, interval: number, delay = 600) {
	const reduced = useReducedMotion();
	const [played, setPlayed] = useState(0);
	useEffect(() => {
		if (reduced) return;
		let start: number | undefined;
		let frame = requestAnimationFrame(function advance(now) {
			start ??= now;
			const next = Math.min(steps, Math.max(0, Math.floor((now - start - delay) / interval)));
			setPlayed(next);
			if (next < steps) frame = requestAnimationFrame(advance);
		});
		return () => cancelAnimationFrame(frame);
	}, [reduced, steps, interval, delay]);
	return reduced ? steps : played;
}
