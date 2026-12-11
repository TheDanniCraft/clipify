import type { ReactNode } from "react";
import { IconCheck } from "@tabler/icons-react";
import { Card, CardContent } from "@components/heroui-client";

export function cycleUnit(cycle: "monthly" | "yearly") {
	return cycle === "yearly" ? "year" : "month";
}

export function formatZero(currency: string) {
	return new Intl.NumberFormat("en", { style: "currency", currency }).format(0);
}

export function days(count: number) {
	return `${count} ${count === 1 ? "day" : "days"}`;
}

/** Label and value on one line, as in an order summary. */
export function SummaryRow({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
	return (
		<div className='flex items-start justify-between gap-4 py-2.5'>
			<div className='min-w-0'>
				<p className='text-sm text-muted'>{label}</p>
				{hint ? <p className='text-xs text-muted'>{hint}</p> : null}
			</div>
			<div className='shrink-0 whitespace-nowrap text-right text-sm font-medium tabular-nums'>{children}</div>
		</div>
	);
}

export function Benefit({ icon, title, children }: { icon: ReactNode; title: ReactNode; children: ReactNode }) {
	return (
		<li className='flex gap-3'>
			<span className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success'>{icon}</span>
			<div className='min-w-0'>
				<p className='font-medium'>{title}</p>
				<p className='text-sm text-muted'>{children}</p>
			</div>
		</li>
	);
}

export type Step = { key: string; title: string; description: ReactNode; when?: ReactNode; state: "done" | "current" | "upcoming" };

/** Numbered steps: side by side on wide screens, stacked on phones. */
export function Steps({ steps, label }: { steps: Step[]; label: string }) {
	return (
		<ol aria-label={label} className='grid gap-3 md:grid-flow-col md:auto-cols-fr'>
			{steps.map((step, index) => (
				<li key={step.key} aria-current={step.state === "current" ? "step" : undefined} className={`flex gap-3 rounded-2xl border p-4 md:flex-col ${step.state === "current" ? "border-accent/50 bg-accent/5" : "border-border"}`}>
					<span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${step.state === "done" ? "bg-success text-success-foreground" : step.state === "current" ? "bg-accent text-accent-foreground" : "bg-surface-secondary text-muted"}`}>{step.state === "done" ? <IconCheck aria-hidden='true' size={16} stroke={3} /> : index + 1}</span>
					<div className='min-w-0'>
						<p className={`text-xs font-medium uppercase tracking-wide tabular-nums ${step.state === "current" ? "text-accent" : "text-muted"}`}>{step.when ?? (step.state === "done" ? "Done" : "Next")}</p>
						<p className='mt-0.5 font-medium'>
							{step.title}
							<span className='sr-only'>{step.state === "done" ? " (done)" : step.state === "current" ? " (in progress)" : " (upcoming)"}</span>
						</p>
						<p className='mt-1 text-sm text-muted'>{step.description}</p>
					</div>
				</li>
			))}
		</ol>
	);
}

export function SectionCard({ title, children }: { title: string; children: ReactNode }) {
	return (
		<Card>
			<CardContent className='gap-5 p-1 sm:p-2'>
				<h3 className='text-base font-semibold'>{title}</h3>
				{children}
			</CardContent>
		</Card>
	);
}

/** Two columns on desktop: the story on the left, a sticky summary with the action on the right. On phones the summary follows the headline. */
export function SplitLayout({ hero, summary, children }: { hero: ReactNode; summary: ReactNode; children: ReactNode }) {
	return (
		<div className='grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]'>
			<div className='lg:col-start-1'>{hero}</div>
			<aside className='lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1'>{summary}</aside>
			<div className='flex flex-col gap-6 lg:col-start-1'>{children}</div>
		</div>
	);
}

export function Hero({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children: ReactNode }) {
	return (
		<section className='flex flex-col gap-3 pt-1'>
			{eyebrow}
			<h2 className='text-balance text-3xl font-semibold tracking-tight sm:text-4xl'>{title}</h2>
			<p className='max-w-2xl text-pretty text-base text-muted'>{children}</p>
		</section>
	);
}
