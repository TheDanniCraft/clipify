"use client";
import { useLocale } from "react-aria-components/I18nProvider";
import { usePlayback } from "@/app/hooks/usePlayback";

const STEPS = 60;

/** A number that counts up in place. The final number reserves the width, so nothing around it moves. */
export default function CountUp({ value, duration = 1300, delay = 500 }: { value: number; duration?: number; delay?: number }) {
	const { locale } = useLocale();
	const progress = usePlayback(STEPS, duration / STEPS, delay) / STEPS;
	const format = (number: number) => new Intl.NumberFormat(locale).format(number);
	return (
		<span className='inline-grid tabular-nums'>
			<span className='invisible col-start-1 row-start-1' aria-hidden='true'>
				{format(value)}
			</span>
			<span className='col-start-1 row-start-1' aria-hidden='true'>
				{format(Math.round(value * (1 - (1 - progress) ** 3)))}
			</span>
			<span className='sr-only'>{format(value)}</span>
		</span>
	);
}
