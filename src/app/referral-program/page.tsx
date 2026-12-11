"use client";

import Link from "next/link";
import { Accordion, Chip } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import { IconArrowRight, IconChartBar, IconChevronDown, IconClock, IconCoin, IconLink, IconRepeat, IconReportMoney, IconUsers } from "@tabler/icons-react";
import FeatureCard from "@components/featureCard";
import Footer from "@components/footer";
import BasicNavbar from "@components/LandingPage/basicNavbar";
import faqs from "@components/ReferralPage/faqs";
import { BillingProduct } from "@types";
import { creemProductSpec } from "@lib/creemCatalog";
import { referralProgram } from "@lib/referralProgram";

const { commissionPercent, cookieDays, joinUrl } = referralProgram;

function commission(cycle: "monthly" | "yearly") {
	const spec = creemProductSpec(BillingProduct.Pro, cycle);
	return new Intl.NumberFormat("en", { style: "currency", currency: spec.currency }).format((spec.price * commissionPercent) / 100 / 100);
}

export default function ReferralProgramPage() {
	const monthly = commission("monthly");
	const yearly = commission("yearly");
	return (
		<>
			<div className='relative flex min-h-dvh flex-col overflow-hidden bg-gradient-to-br from-brand-800 to-brand-400'>
				<BasicNavbar />
				<div className='pointer-events-none absolute inset-[-20%] bg-hero-vignette opacity-30 mix-blend-multiply blur-3xl' />
				<main className='container mx-auto flex flex-1 flex-col justify-center overflow-hidden px-8 py-16'>
					<section className='z-20 grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]'>
						<div className='flex flex-col items-start gap-6'>
							<Chip variant='soft' className='bg-white/15 text-white'>
								Clipify referral program
							</Chip>
							<h1 className='bg-hero-section-title bg-clip-text text-left text-[clamp(40px,10vw,44px)] font-bold leading-[1.1] tracking-tighter text-transparent sm:text-[64px]'>
								Recommend Clipify,
								<br />
								earn on every payment.
							</h1>
							<p className='max-w-xl text-white/70 sm:text-[18px] sm:leading-7'>
								Share Clipify with other streamers and get {commissionPercent}% of what they pay for Clipify Pro. That&apos;s {monthly} every month per subscriber, or {yearly} for every yearly plan.
							</p>
							<div className='flex flex-wrap items-center gap-3 text-xs text-white/90'>
								<span className='rounded-full border border-white/20 bg-white/10 px-3 py-1'>{commissionPercent}% commission</span>
								<span className='rounded-full border border-white/20 bg-white/10 px-3 py-1'>{cookieDays} day cookie</span>
								<span className='rounded-full border border-white/20 bg-white/10 px-3 py-1'>Paid out twice a month</span>
							</div>
							<div className='flex flex-col items-start gap-3 sm:flex-row sm:items-center'>
								<Link href={joinUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", size: "lg" })}>
									Join the program
								</Link>
								<Link href='#details' className={buttonVariants({ variant: "secondary", size: "lg", className: "bg-white/10 text-white hover:bg-white/20" })}>
									See details
									<IconArrowRight aria-hidden='true' size={18} />
								</Link>
							</div>
						</div>

						<div className='relative'>
							<div className='absolute -inset-4 rounded-2xl bg-brand-400/25 blur-2xl' />
							<div className='relative rounded-2xl border border-white/10 bg-white/10 p-6 backdrop-blur'>
								<div className='flex items-center justify-between'>
									<p className='text-xs uppercase tracking-wider text-white/70'>What you earn</p>
									<IconCoin aria-hidden='true' className='text-white/70' size={18} />
								</div>
								<div className='mt-4 grid grid-cols-2 gap-4'>
									<div className='rounded-xl border border-white/10 bg-white/10 p-4'>
										<p className='text-xs text-white/70'>Per monthly subscriber</p>
										<p className='text-2xl font-bold text-white'>{monthly}</p>
										<p className='text-xs text-white/60'>every month</p>
									</div>
									<div className='rounded-xl border border-white/10 bg-white/10 p-4'>
										<p className='text-xs text-white/70'>Per yearly subscriber</p>
										<p className='text-2xl font-bold text-white'>{yearly}</p>
										<p className='text-xs text-white/60'>every year</p>
									</div>
									<div className='rounded-xl border border-white/10 bg-white/10 p-4'>
										<p className='text-xs text-white/70'>Commission</p>
										<p className='text-2xl font-bold text-white'>{commissionPercent}%</p>
									</div>
									<div className='rounded-xl border border-white/10 bg-white/10 p-4'>
										<p className='text-xs text-white/70'>Cookie</p>
										<p className='text-2xl font-bold text-white'>{cookieDays} days</p>
									</div>
								</div>
								<div className='mt-6 flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 p-4'>
									<div className='flex size-9 items-center justify-center rounded-full bg-white/15'>
										<IconUsers aria-hidden='true' size={18} className='text-white/80' />
									</div>
									<div>
										<p className='text-sm font-semibold text-white'>10 streamers on Pro</p>
										<p className='text-xs text-white/60'>That&apos;s about {new Intl.NumberFormat("en", { style: "currency", currency: "EUR" }).format((creemProductSpec(BillingProduct.Pro, "monthly").price * commissionPercent * 10 * 12) / 100 / 100)} a year for you, from monthly plans alone.</p>
									</div>
								</div>
							</div>
						</div>
					</section>
				</main>
			</div>

			<div id='details' className='w-full bg-background px-4 py-24'>
				<div className='mx-auto max-w-6xl'>
					<div className='mb-16 text-center'>
						<Chip color='accent' className='mb-4'>
							How it works
						</Chip>
						<h2 className='mb-4 text-4xl font-bold'>Share Clipify, get paid for every subscriber</h2>
						<p className='mx-auto max-w-2xl text-lg text-muted'>Join through Creem, our payment provider, and get your personal link right away. Creem tracks your referrals and pays you out.</p>
					</div>
					<div className='mb-16 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3'>
						<FeatureCard title='Open to everyone' description="You don't need a big audience. If you use Clipify and like it, you can recommend it." icon={IconUsers} />
						<FeatureCard title='One personal link' description='Share it in your stream panels, chat commands, videos or anywhere else you talk about your setup.' icon={IconLink} />
						<FeatureCard title={`${cookieDays} day tracking`} description={`If someone subscribes within ${cookieDays} days of clicking your link, the sale counts for you.`} icon={IconClock} />
						<FeatureCard title='Earn on every payment' description={`You get ${commissionPercent}% of each payment your referrals make for Clipify Pro.`} icon={IconRepeat} />
						<FeatureCard title='Live stats' description='See clicks, sales and earnings in the Creem affiliate portal.' icon={IconChartBar} />
						<FeatureCard title='Payouts twice a month' description='Creem pays out on the 1st and 15th, by bank transfer or crypto.' icon={IconReportMoney} />
					</div>
					<div className='flex flex-col items-center text-center'>
						<h3 className='mb-3 text-2xl font-bold'>Ready to start?</h3>
						<p className='mb-6 max-w-xl text-muted'>Sign up once, get your link and start earning on every Clipify Pro subscription you bring in.</p>
						<Link href={joinUrl} target='_blank' rel='noopener noreferrer' className={buttonVariants({ variant: "primary", size: "lg" })}>
							Join the program
						</Link>
					</div>
				</div>
			</div>

			<div id='faq' className='w-full bg-background px-4 pb-24'>
				<div className='mx-auto max-w-6xl'>
					<div className='mb-16 text-center'>
						<Chip color='accent' className='mb-4'>
							FAQs
						</Chip>
						<h2 className='mb-4 text-4xl font-bold'>Frequently asked questions</h2>
					</div>
					<Accordion allowsMultipleExpanded variant='default'>
						{faqs.map((item, index) => (
							<Accordion.Item key={item.title} id={String(index)}>
								<Accordion.Heading>
									<Accordion.Trigger className='px-6 py-5 text-base md:py-6'>
										<span>{item.title}</span>
										<Accordion.Indicator>
											<IconChevronDown width={24} />
										</Accordion.Indicator>
									</Accordion.Trigger>
								</Accordion.Heading>
								<Accordion.Panel>
									<Accordion.Body className='px-6 pb-6 text-base leading-relaxed'>{item.content}</Accordion.Body>
								</Accordion.Panel>
							</Accordion.Item>
						))}
					</Accordion>
				</div>
			</div>
			<Footer />
		</>
	);
}
