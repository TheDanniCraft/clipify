import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { validateAuth } from "@actions/auth";
import { getBaseUrl } from "@actions/utils";
import BasicNavbar from "@components/LandingPage/basicNavbar";
import Footer from "@components/footer";
import GiftPayment from "@components/gift/giftPayment";
import OpenGift, { type GiftView } from "@components/gift/openGift";
import { resolveCreemDisplayPrices } from "@/server/creem/catalog";
import { themeById } from "@lib/giftThemes";
import { findGift, findOpening, giftBlocker, savesGifts } from "@/server/gifts";
import { giftLength } from "@lib/gifts";

const readGift = cache((code: string) => findGift(code));
type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ preview?: string; paid?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const gift = await readGift((await params).code);
	const title = gift ? `${gift.sender} sent you a ${themeById(gift.theme).words.present} 🎁` : "Gift not found";
	const description = gift ? `${giftLength(gift.months)} of Clipify Pro is waiting for you.` : "This gift link doesn't exist.";
	return { title: `${title} | Clipify`, description, robots: { index: false }, openGraph: { title, description }, twitter: { card: "summary", title, description } };
}

/** Opening the page never opens the gift, so link previews in chats can't use it up. */
export default async function GiftPage({ params, searchParams }: Props) {
	const { preview, paid } = await searchParams;
	const [gift, user, base] = await Promise.all([readGift((await params).code), validateAuth(), getBaseUrl()]);
	if (!gift) notFound();
	const isOwn = gift.kind !== "admin" && user && user.id === gift.senderId;
	const blocker = giftBlocker(gift);
	// Only the buyer may know that a checkout is still open.
	if (blocker === "NOT_PAID" && !isOwn) notFound();
	if (blocker === "NOT_PAID")
		return (
			<div className='bg-background text-foreground'>
				<BasicNavbar shouldHideOnScroll={false} />
				<GiftPayment />
				<Footer />
			</div>
		);
	const needsCard = gift.requiresCard && !(user && (await savesGifts(user.id)));
	const [result, prices] = await Promise.all([user ? findOpening(gift.id, user.id) : null, needsCard ? resolveCreemDisplayPrices() : null]);
	const view: GiftView = blocker === "ALREADY_OPENED" ? "taken" : blocker ? "ended" : isOwn ? "own" : user ? "ready" : "signed-out";
	// The words are a surprise, and strangers with an old link have no business reading them.
	const message = result || view === "own" || view === "ready" ? (gift.message ?? "") : "";
	return (
		<div className='relative bg-background text-foreground'>
			<BasicNavbar isOverlay shouldHideOnScroll={false} />
			<OpenGift key={view} code={gift.code} url={new URL(`/gift/${gift.code}`, base).toString()} sender={gift.sender} months={gift.months} theme={themeById(gift.theme)} message={message} startsInPreview={preview === "1"} startsPacking={view === "own" && paid === "1"} view={view} result={result} renewsAt={prices?.monthly.formatted ?? null} />
			<Footer />
		</div>
	);
}
