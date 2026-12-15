"use client";

import { Accordion, Card, Link } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowRight, IconAward, IconCheck, IconChevronDown, IconDeviceGamepad2, IconHeartHandshake, IconHandClick } from "@tabler/icons-react";
import Footer from "@components/footer";
import BasicNavbar from "@components/LandingPage/basicNavbar";
import faqs from "@components/ReferralPage/faqs";
import EarningsCalculator from "@components/ReferralPage/earningsCalculator";
import { referralProgram } from "@lib/referralProgram";

const { commissionPercent, cookieDays, joinUrl, contactUrl } = referralProgram;

const facts = [`${commissionPercent}% of every payment`, `${cookieDays} day tracking`, "Paid out on the 1st and 15th", "No audience minimum"];

const steps = [
	{ before: "Join through Creem and get your ", highlight: "personal link", after: " right away." },
	{ before: "Share it in your panels, a chat command or your videos, ", highlight: "wherever you talk about your setup", after: "." },
	{ before: "Earn ", highlight: `${commissionPercent}% of every payment`, after: " your referrals make, for as long as they stay subscribed." },
];

const eventIdeas = [
	{ icon: IconDeviceGamepad2, title: "Esports tournaments", text: "Highlights between matches and a recap for the finale." },
	{ icon: IconAward, title: "Community awards", text: "Let chat vote for the clip of the year." },
	{ icon: IconHeartHandshake, title: "Charity streams", text: "Replay the best moments while the total climbs." },
	{ icon: IconHandClick, title: "Your idea", text: "Tell us what your event needs and we'll build it with you." },
];

export default function ReferralProgramPage() {
	return (
		<>
			<main id='referral-program'>
				<div className='bg-background text-foreground'>
					<BasicNavbar classNames={{ wrapper: "max-w-7xl" }} />
					<section className='mx-auto grid max-w-7xl items-center gap-12 px-6 pb-16 pt-12 sm:px-8 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16 lg:pb-24' aria-labelledby='hero-heading'>
						<div>
							<p className='mb-5 text-sm font-medium text-accent dark:text-violet-300'>Clipify referral program</p>
							<h1 id='hero-heading' className='text-[clamp(2.5rem,5.5vw,4.5rem)] font-semibold leading-[1.04] tracking-tight'>
								Recommend Clipify.
								<br />
								<span className='text-accent dark:text-violet-300'>Earn on every payment.</span>
							</h1>
							<p className='mt-6 max-w-lg text-lg leading-relaxed text-muted'>Share Clipify with other streamers and get a cut of what they pay for Pro, for as long as they stay subscribed. No cap on how many you bring in.</p>
							<div className='mt-7 flex flex-wrap gap-3'>
								<Link href={joinUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", size: "lg", className: "gap-2" })}>
									Join the program
									<IconArrowRight size={18} aria-hidden='true' />
								</Link>
								<Link href='#partners' className={buttonVariants({ variant: "secondary", size: "lg" })}>
									Partner with us
								</Link>
							</div>
							<ul className='mt-8 grid max-w-lg grid-cols-1 gap-x-6 gap-y-2 text-sm text-muted sm:grid-cols-2'>
								{facts.map((fact) => (
									<li key={fact} className='flex items-center gap-2'>
										<IconCheck size={16} className='shrink-0 text-accent dark:text-violet-300' aria-hidden='true' />
										{fact}
									</li>
								))}
							</ul>
						</div>
						<EarningsCalculator contactUrl={contactUrl} />
					</section>
				</div>

				<div className='bg-background'>
					<section aria-labelledby='how-heading' className='mx-auto max-w-7xl border-t border-border px-6 py-16 sm:px-8 sm:py-24'>
						<div className='mb-10 max-w-xl'>
							<p className='mb-3 text-sm text-accent dark:text-violet-300'>How it works</p>
							<h2 id='how-heading' className='text-3xl font-semibold tracking-tight sm:text-4xl'>
								From your link to your payout.
							</h2>
						</div>
						<ol className='grid gap-4 md:grid-cols-3'>
							{steps.map((step, i) => (
								<li key={step.highlight}>
									<Card className='h-full p-6 sm:p-8'>
										<p className='text-sm tabular-nums text-muted'>Step {i + 1}</p>
										<p className='mt-6 text-xl font-medium leading-snug tracking-tight'>
											{step.before}
											<span className='text-accent dark:text-violet-300'>{step.highlight}</span>
											{step.after}
										</p>
									</Card>
								</li>
							))}
						</ol>
					</section>

					<section id='partners' aria-labelledby='partners-heading' className='mx-auto max-w-7xl scroll-mt-20 border-t border-border px-6 py-16 sm:px-8 sm:py-24'>
						<div className='mb-10 max-w-2xl'>
							<p className='mb-3 text-sm text-accent dark:text-violet-300'>Beyond the link</p>
							<h2 id='partners-heading' className='text-3xl font-semibold tracking-tight sm:text-4xl'>
								Thinking bigger? Let&apos;s work together.
							</h2>
						</div>
						<div className='grid gap-4 lg:grid-cols-[0.8fr_1.2fr]'>
							<Card className='flex flex-col p-6 sm:p-8'>
								<p className='text-sm text-muted'>For networks and big communities</p>
								<h3 className='mt-3 text-2xl font-semibold tracking-tight'>Custom affiliate terms</h3>
								<p className='mt-3 leading-relaxed text-muted'>If you reach a lot of streamers, we&apos;ll agree on a higher commission that fits your audience.</p>
								<div className='my-8 flex flex-1 flex-col justify-center rounded-2xl bg-accent/10 p-6'>
									<p className='text-5xl font-semibold tracking-tight text-accent tabular-nums dark:text-violet-300'>1,000+</p>
									<p className='mt-2 text-sm text-muted'>streamers you can reach? Your rate, your terms.</p>
								</div>
								<Link href={contactUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "secondary", className: "gap-2 self-start" })}>
									Ask about custom terms
									<IconArrowRight size={18} aria-hidden='true' />
								</Link>
							</Card>
							<Card className='p-6 sm:p-8'>
								<p className='text-sm text-muted'>For events</p>
								<h3 className='mt-3 text-2xl font-semibold tracking-tight'>We build Clipify into your event</h3>
								<p className='mt-3 leading-relaxed text-muted'>Custom clip voting, a highlight show for the finale or something nobody has done yet.</p>
								<ul className='mt-6 grid gap-x-6 gap-y-5 sm:grid-cols-2'>
									{eventIdeas.map((idea) => (
										<li key={idea.title} className='flex gap-3'>
											<span className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent dark:text-violet-300'>
												<idea.icon size={18} aria-hidden='true' />
											</span>
											<div>
												<p className='font-medium'>{idea.title}</p>
												<p className='mt-1 text-sm leading-relaxed text-muted'>{idea.text}</p>
											</div>
										</li>
									))}
								</ul>
								<Link href={contactUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", className: "mt-8 gap-2 self-start" })}>
									Pitch your event
									<IconArrowRight size={18} aria-hidden='true' />
								</Link>
							</Card>
						</div>
					</section>

					<section id='faq' aria-labelledby='faq-heading' className='scroll-mt-20 border-t border-border'>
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
