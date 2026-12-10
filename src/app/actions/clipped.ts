"use server";

import { validateAuth } from "@actions/auth";
import { CLIPPED_YEAR } from "@lib/clipped/recap";
import { hideRecap, isRecapYear, publishRecap, readClippedRecap, readPublicYears, readSavedRecap } from "@/server/clipped";

type Viewer = Exclude<Awaited<ReturnType<typeof validateAuth>>, false>;
const creatorOf = (user: Viewer) => ({ id: user.id, name: user.username, avatarUrl: user.avatar ?? null });

/** Without a year, or with one that isn't available, this is the newest recap. */
export async function getClippedRecap(input: { timeZone: string; year?: number }) {
	if (!input || typeof input.timeZone !== "string") return { ok: false as const, code: "INVALID_INPUT" };
	const user = await validateAuth();
	if (!user) return { ok: false as const, code: "UNAUTHENTICATED" };
	const year = typeof input.year === "number" && isRecapYear(input.year) ? input.year : CLIPPED_YEAR;
	const publicYears = await readPublicYears(user.id);
	const years = [...new Set([CLIPPED_YEAR, ...publicYears])].sort((a, b) => b - a);
	// Once it is public, creators see exactly what their visitors see.
	const saved = publicYears.includes(year) ? await readSavedRecap(user.id, year) : null;
	if (saved) return { ok: true as const, complete: true, recap: saved, isPublic: true, years };
	// Past years stay available only as public recaps.
	const shown = year === CLIPPED_YEAR || process.env.NODE_ENV === "development" ? year : CLIPPED_YEAR;
	const result = await readClippedRecap(creatorOf(user), input.timeZone, shown);
	return result.ok ? { ...result, isPublic: false, years } : result;
}

/** Publishing stores the recap as it is now, so the public page never reads someone's library. */
export async function setRecapPublic(input: { timeZone: string; year: number; isPublic: boolean }) {
	if (!input || typeof input.timeZone !== "string" || typeof input.isPublic !== "boolean" || !isRecapYear(input.year)) return { ok: false as const, code: "INVALID_INPUT" };
	const user = await validateAuth();
	if (!user) return { ok: false as const, code: "UNAUTHENTICATED" };
	// Publishing is the creator's own decision, also while an admin views their account.
	if ("adminView" in user && user.adminView) return { ok: false as const, code: "FORBIDDEN" };
	if (!input.isPublic) {
		await hideRecap(user.id, input.year);
		return { ok: true as const };
	}
	const result = await readClippedRecap(creatorOf(user), input.timeZone, input.year);
	if (!result.ok) return result;
	if (!result.recap.cards.length) return { ok: false as const, code: "EMPTY_RECAP" };
	await publishRecap(user.id, result.recap);
	return { ok: true as const };
}
