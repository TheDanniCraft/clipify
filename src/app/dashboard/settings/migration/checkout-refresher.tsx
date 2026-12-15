"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** After Creem redirects back, the webhook may land a few seconds later; refresh until it does. */
export default function CheckoutRefresher({ active }: { active: boolean }) {
	const router = useRouter();
	useEffect(() => {
		if (!active) return;
		let count = 0;
		const timer = setInterval(() => {
			count += 1;
			router.refresh();
			if (count >= 10) clearInterval(timer);
		}, 3000);
		return () => clearInterval(timer);
	}, [active, router]);
	return null;
}
