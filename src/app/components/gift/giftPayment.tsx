"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, Spinner } from "@heroui/react";

/** Creem confirms a payment within seconds, usually after the buyer is already back here. */
const CHECK_EVERY = 3000;
const SLOW_AFTER = 30_000;

/** Between the checkout and the packing. The page shows the present once the payment is confirmed. */
export default function GiftPayment() {
	const router = useRouter();
	const [isSlow, setIsSlow] = useState(false);

	useEffect(() => {
		const check = setInterval(() => router.refresh(), CHECK_EVERY);
		const slow = setTimeout(() => setIsSlow(true), SLOW_AFTER);
		return () => {
			clearInterval(check);
			clearTimeout(slow);
		};
	}, [router]);

	return (
		<main className='flex min-h-[calc(100dvh-4rem)] items-center justify-center px-4 py-12'>
			<Card className='w-full max-w-md items-center gap-5 p-8 text-center'>
				<Spinner size='lg' aria-hidden='true' />
				<div role='status' className='flex flex-col gap-2'>
					<h1 className='text-2xl font-bold tracking-tight'>Confirming your payment</h1>
					<p className='text-pretty text-muted'>{isSlow ? "This is taking a little longer than usual." : "This only takes a moment."} Afterwards you can pack your gift.</p>
				</div>
			</Card>
		</main>
	);
}
