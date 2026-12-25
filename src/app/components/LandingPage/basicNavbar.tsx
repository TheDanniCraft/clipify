"use client";

import { trackProductEvent } from "@lib/analytics";
import { Button, Link, Separator, cn } from "@heroui/react";
import { buttonVariants } from "@heroui/styles";
import React from "react";

import Logo from "@components/logo";
import { IconChevronRight, IconMenu2, IconX } from "@tabler/icons-react";

const menuItems = [
	{ name: "Home", href: "/#home" },
	{ name: "Features", href: "/features" },
	{ name: "Pricing", href: "/pricing" },
	{ name: "Community", href: "/community" },
	{ name: "Demo", href: "/#demo" },
	{ name: "FAQ", href: "/#faq" },
];

type BasicNavbarProps = React.ComponentPropsWithoutRef<"nav"> & {
	classNames?: {
		base?: string;
		wrapper?: string;
		item?: string;
	};
	shouldHideOnScroll?: boolean;
	/** Lies see-through on top of a dark picture instead of taking its own space. */
	isOverlay?: boolean;
};

const BasicNavbar = React.forwardRef<HTMLElement, BasicNavbarProps>(({ classNames = {}, shouldHideOnScroll = true, isOverlay = false, className, ...props }, ref) => {
	const [isMenuOpen, setIsMenuOpen] = React.useState(false);
	const [isHidden, setIsHidden] = React.useState(false);
	const lastScrollY = React.useRef(0);
	const menuButtonRef = React.useRef<HTMLButtonElement>(null);

	React.useEffect(() => {
		if (!isMenuOpen) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setIsMenuOpen(false);
				menuButtonRef.current?.focus();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [isMenuOpen]);

	React.useEffect(() => {
		if (!shouldHideOnScroll) return;
		const handleScroll = () => {
			const currentScrollY = window.scrollY;
			setIsHidden(currentScrollY > lastScrollY.current && currentScrollY > 64 && !isMenuOpen);
			lastScrollY.current = currentScrollY;
		};
		window.addEventListener("scroll", handleScroll, { passive: true });
		return () => window.removeEventListener("scroll", handleScroll);
	}, [isMenuOpen, shouldHideOnScroll]);

	React.useEffect(() => {
		document.body.style.overflow = isMenuOpen ? "hidden" : "";
		return () => {
			document.body.style.overflow = "";
		};
	}, [isMenuOpen]);

	return (
		<nav ref={ref} {...props} className={cn("sticky top-0 z-40 w-full bg-background/95 backdrop-blur-lg backdrop-saturate-150 transition-transform duration-300", isOverlay && "dark absolute", isOverlay && !isMenuOpen && "bg-transparent backdrop-blur-none backdrop-saturate-100", isMenuOpen && "bg-background", isHidden && "-translate-y-full", classNames.base, className)}>
			<header className={cn("mx-auto flex h-[60px] w-full max-w-[1024px] items-center justify-between px-8", classNames.wrapper)}>
				<Link href='/' className='flex items-center'>
					<Logo size={34} />
					<span className='ml-2 text-lg font-bold text-foreground'>Clipify</span>
				</Link>

				<ul className='hidden items-center justify-center gap-4 md:flex'>
					{menuItems.map((item) => (
						<li className={cn("text-foreground", classNames.item)} key={item.href}>
							<Link className='text-sm font-bold text-foreground' href={item.href}>
								{item.name}
							</Link>
						</li>
					))}
				</ul>

				<div className='ml-2 hidden items-center gap-2 md:flex'>
					<Link className={cn(buttonVariants({ variant: "ghost" }), "text-foreground")} href='/login'>
						Login
					</Link>
					<Link className={buttonVariants({ variant: "primary", className: "gap-2" })} href='/login' onPress={() => trackProductEvent("marketing_cta_click", { placement: "navbar", action: "start_free" })}>
						Start free
						<IconChevronRight />
					</Link>
				</div>

				<Button ref={menuButtonRef} type='button' isIconOnly variant='ghost' className='text-foreground md:hidden' aria-expanded={isMenuOpen} aria-controls={isMenuOpen ? "public-mobile-navigation" : undefined} aria-label='Toggle navigation menu' onPress={() => setIsMenuOpen((open) => !open)}>
					{isMenuOpen ? <IconX /> : <IconMenu2 />}
				</Button>
			</header>

			{isMenuOpen ? (
				<div id='public-mobile-navigation' className='max-h-fit bg-background pb-6 pt-6 shadow-medium md:hidden'>
					<ul className='flex flex-col gap-2 px-4'>
						<li>
							<Link href='/login' onPress={() => setIsMenuOpen(false)} className={buttonVariants({ variant: "secondary", fullWidth: true })}>
								Sign In
							</Link>
						</li>
						<li className='mb-4'>
							<Link
								href='/login'
								onPress={() => {
									setIsMenuOpen(false);
									trackProductEvent("marketing_cta_click", { placement: "navbar_mobile", action: "start_free" });
								}}
								className={buttonVariants({ variant: "primary", fullWidth: true, className: "" })}
							>
								Start free
							</Link>
						</li>
						{menuItems.map((item, index) => (
							<li key={item.href}>
								<Link className='mb-2 w-full text-base text-foreground' href={item.href} onPress={() => setIsMenuOpen(false)}>
									{item.name}
								</Link>
								{index < menuItems.length - 1 ? <Separator className='opacity-50' /> : null}
							</li>
						))}
					</ul>
				</div>
			) : null}
		</nav>
	);
});

BasicNavbar.displayName = "BasicNavbar";

export default BasicNavbar;
