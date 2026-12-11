"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";
import styles from "./MemberCard.module.css";

/** The Clipify collectible card: it tilts towards the pointer and its foil catches the light. */
export default function FoilCard({ label, children }: { label?: string; children: ReactNode }) {
	const cardRef = useRef<HTMLElement>(null);

	function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || event.pointerType === "touch") return;
		const card = cardRef.current;
		if (!card) return;
		// Measure the stationary wrapper, not the rotating card, to avoid jitter.
		const rect = event.currentTarget.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
		const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
		card.style.setProperty("--pointer-x", `${x * 100}%`);
		card.style.setProperty("--pointer-y", `${y * 100}%`);
		card.style.setProperty("--rotate-x", `${(0.5 - y) * 14}deg`);
		card.style.setProperty("--rotate-y", `${(x - 0.5) * 16}deg`);
		card.dataset.active = "true";
	}

	function resetTilt() {
		const card = cardRef.current;
		if (!card) return;
		card.dataset.active = "false";
		card.style.setProperty("--rotate-x", "0deg");
		card.style.setProperty("--rotate-y", "0deg");
	}

	return (
		<div className={styles.stage} onPointerMove={handlePointerMove} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
			<article ref={cardRef} className={styles.card} aria-label={label}>
				<div aria-hidden='true' className={styles.foil} />
				<div aria-hidden='true' className={styles.symbols} />
				<div aria-hidden='true' className={styles.glare} />
				<div className={styles.content}>{children}</div>
			</article>
		</div>
	);
}
