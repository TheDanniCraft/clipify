"use client";

import { Accordion, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowRight, IconChevronDown } from "@tabler/icons-react";
import Footer from "@components/footer";
import BasicNavbar from "@components/LandingPage/basicNavbar";
import faqs from "@components/ReferralPage/faqs";
import { BillingProduct } from "@types";
import { creemProductSpec } from "@lib/creemCatalog";
import { referralProgram } from "@lib/referralProgram";

const { commissionPercent, cookieDays, joinUrl } = referralProgram;

function formatCommission(cycle: "monthly" | "yearly", multiplier = 1) {
	const spec = creemProductSpec(BillingProduct.Pro, cycle);
	return new Intl.NumberFormat("en", { style: "currency", currency: spec.currency }).format((spec.price * commissionPercent * multiplier) / 100 / 100);
}

const steps = [
	{ title: "Join through Creem", text: "Sign up in the Creem affiliate portal. Creem handles payments for Clipify and gives you your personal link right away." },
	{ title: "Share your link", text: "Put it in your stream panels, a chat command, your videos or anywhere you talk about your setup." },
	{ title: "Get paid", text: `Earn ${commissionPercent}% of every payment your referrals make for Clipify Pro. Creem pays out on the 1st and 15th.` },
];

const details = [
	{ title: "Open to everyone", text: "You don't need a big audience. If you use Clipify and like it, you can recommend it." },
	{ title: `${cookieDays} day tracking`, text: `If someone subscribes within ${cookieDays} days of clicking your link, the sale counts for you.` },
	{ title: "Live stats", text: "See clicks, sales and earnings in the Creem affiliate portal." },
	{ title: "Payouts by bank or crypto", text: "Creem pays out twice a month, by bank transfer or crypto." },
];

export default function ReferralProgramPage() {
	const monthly = formatCommission("monthly");
	const yearly = formatCommission("yearly");
	const tenMonthly = formatCommission("monthly", 10 * 12);

	const stats = [
		{ label: "Per monthly subscriber", value: monthly, note: "every month" },
		{ label: "Per yearly subscriber", value: yearly, note: "every year" },
		{ label: "Commission", value: `${commissionPercent}%`, note: "on every payment" },
		{ label: "Tracking", value: `${cookieDays} days`, note: "after the first click" },
	];

	return (
		<>
			<main id='referral-program'>
				<div className='bg-background text-foreground'>
					<BasicNavbar classNames={{ wrapper: "max-w-7xl" }} />
					<section className='mx-auto max-w-7xl px-6 pb-12 pt-12 sm:px-8 sm:pt-20' aria-labelledby='hero-heading'>
						<div className='mx-auto max-w-3xl text-center'>
							<p className='mb-5 text-sm font-medium text-accent dark:text-violet-300'>Clipify referral program</p>
							<h1 id='hero-heading' className='text-[clamp(2.5rem,6vw,5rem)] font-semibold leading-[1.04] tracking-tight'>
								Recommend Clipify.
								<br />
								<span className='text-accent dark:text-violet-300'>Earn on every payment.</span>
							</h1>
							<p className='mx-auto mt-6 max-w-xl text-lg leading-relaxed text-muted'>
								Share Clipify with other streamers and get {commissionPercent}% of what they pay for Clipify Pro. That&apos;s {monthly} every month per subscriber, or {yearly} for every yearly plan.
							</p>
							<div className='mt-7 flex flex-wrap justify-center gap-3'>
								<Link href={joinUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", size: "lg", className: "gap-2" })}>
									Join the program
									<IconArrowRight size={18} aria-hidden='true' />
								</Link>
								<Link href='#how-it-works' className={buttonVariants({ variant: "secondary", size: "lg" })}>
									See how it works
								</Link>
							</div>
							<p className='mt-4 text-sm text-muted'>Free to join. Paid out twice a month.</p>
						</div>

						<dl className='mx-auto mt-14 grid max-w-5xl grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border lg:grid-cols-4'>
							{stats.map((stat) => (
								<div key={stat.label} className='bg-background p-5 sm:p-6'>
									<dt className='text-sm text-muted'>{stat.label}</dt>
									<dd className='mt-2 text-3xl font-semibold tracking-tight tabular-nums'>{stat.value}</dd>
									<dd className='mt-1 text-sm text-muted'>{stat.note}</dd>
								</div>
							))}
						</dl>
						<p className='mx-auto mt-6 max-w-5xl text-sm text-muted'>
							Bring in 10 streamers on monthly Pro and that&apos;s about <span className='font-medium text-foreground'>{tenMonthly}</span> a year for you.
						</p>
					</section>
				</div>

				<div className='bg-background'>
					<section id='how-it-works' aria-labelledby='how-heading' className='mx-auto max-w-7xl scroll-mt-20 border-t border-border px-6 py-14 sm:px-8 sm:py-20'>
						<div className='grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16'>
							<h2 id='how-heading' className='max-w-xs text-3xl font-semibold tracking-tight'>
								From your link to your payout.
							</h2>
							<ol className='grid gap-8 sm:grid-cols-3'>
								{steps.map((step, i) => (
									<li key={step.title}>
										<p className='mb-4 text-sm tabular-nums text-accent dark:text-violet-300'>0{i + 1}</p>
										<h3 className='font-semibold'>{step.title}</h3>
										<p className='mt-2 text-sm leading-relaxed text-muted'>{step.text}</p>
									</li>
								))}
							</ol>
						</div>
					</section>

					<section aria-labelledby='details-heading' className='border-y border-border'>
						<div className='mx-auto max-w-7xl px-6 py-16 sm:px-8 sm:py-24'>
							<div className='mb-10 max-w-xl'>
								<p className='mb-3 text-sm text-accent dark:text-violet-300'>The details</p>
								<h2 id='details-heading' className='text-3xl font-semibold tracking-tight sm:text-4xl'>
									Simple terms.
									<br />
									No audience minimum.
								</h2>
							</div>
							<div className='grid gap-8 sm:grid-cols-2 lg:grid-cols-4'>
								{details.map((item) => (
									<div key={item.title} className='border-t border-border pt-6'>
										<h3 className='font-semibold'>{item.title}</h3>
										<p className='mt-2 text-sm leading-relaxed text-muted'>{item.text}</p>
									</div>
								))}
							</div>
						</div>
					</section>

					<section id='faq' aria-labelledby='faq-heading' className='scroll-mt-20'>
						<div className='mx-auto grid max-w-7xl gap-8 px-6 py-16 sm:px-8 sm:py-24 lg:grid-cols-[0.7fr_1fr] lg:gap-20'>
							<div>
								<p className='mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-accent dark:text-violet-300'>Before you join</p>
								<h2 id='faq-heading' className='text-3xl font-bold tracking-tight sm:text-4xl'>
									Questions about the program.
								</h2>
								<p className='mt-4 text-sm leading-relaxed text-foreground/75'>Payouts, tracking and your stats are handled in the Creem affiliate portal.</p>
							</div>
							<Accordion allowsMultipleExpanded variant='default'>
								{faqs.map((item, i) => (
									<Accordion.Item key={item.title} id={String(i)}>
										<Accordion.Heading>
											<Accordion.Trigger className='py-5 text-base'>
												<span>{item.title}</span>
												<Accordion.Indicator>
													<IconChevronDown size={20} />
												</Accordion.Indicator>
											</Accordion.Trigger>
										</Accordion.Heading>
										<Accordion.Panel>
											<Accordion.Body className='pb-6 text-sm leading-relaxed text-foreground/75'>{item.content}</Accordion.Body>
										</Accordion.Panel>
									</Accordion.Item>
								))}
							</Accordion>
						</div>
					</section>

					<section aria-labelledby='start-heading' className='mx-auto max-w-7xl border-t border-border px-6 py-16 text-center sm:px-8 sm:py-24'>
						<h2 id='start-heading' className='text-3xl font-bold tracking-tight sm:text-4xl'>
							Ready to start?
						</h2>
						<p className='mx-auto mb-7 mt-4 max-w-lg text-base leading-relaxed text-muted'>Sign up once, get your link and earn on every Clipify Pro subscription you bring in.</p>
						<Link href={joinUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", size: "lg", className: "gap-2" })}>
							Join the program
							<IconArrowRight size={18} aria-hidden='true' />
						</Link>
					</section>
				</div>
			</main>
			<Footer />
		</>
	);
}
