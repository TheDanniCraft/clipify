"use server";

import { z } from "zod";
import { validateAuth } from "@actions/auth";
import { ownsCreator } from "@/auth/creator-ownership";
import { CLIPPED_YEAR } from "@lib/clipped/recap";
import type { Answers } from "@lib/clipped/types";
import { hideRecap, isRecapYear, publishRecap, readClippedRecap, readPublicYears, readSavedRecap, readVotes, saveVotes } from "@/server/clipped";

type Viewer = Exclude<Awaited<ReturnType<typeof validateAuth>>, false>;
const creatorOf = (user: Viewer) => ({ id: user.id, name: user.username, avatarUrl: user.avatar ?? null });
const isAdminView = (user: Viewer) => Boolean("adminView" in user && user.adminView);

const votesSchema = z.record(z.string().regex(/^[a-z-]{1,40}$/), z.string().min(1).max(2000)).refine((votes) => Object.keys(votes).length <= 20);

/** The recap belongs to the creator alone: their team can watch it once it is public. Nobody publishes or votes for them, also while an admin views their account. */
async function requireCreator() {
	const user = await validateAuth();
	if (!user) return { ok: false as const, code: "UNAUTHENTICATED" };
	if (isAdminView(user) || !(await ownsCreator(user.id))) return { ok: false as const, code: "FORBIDDEN" };
	return { ok: true as const, user };
}

/** Without a year, or with one that isn't available, this is the newest recap. */
export async function getClippedRecap(input: { timeZone: string; year?: number }) {
	if (!input || typeof input.timeZone !== "string") return { ok: false as const, code: "INVALID_INPUT" };
	const user = await validateAuth();
	if (!user) return { ok: false as const, code: "UNAUTHENTICATED" };
	const canVote = !isAdminView(user);
	if (canVote && !(await ownsCreator(user.id))) return { ok: false as const, code: "FORBIDDEN" };
	const year = typeof input.year === "number" && isRecapYear(input.year) ? input.year : CLIPPED_YEAR;
	const publicYears = await readPublicYears(user.id);
	const years = [...new Set([CLIPPED_YEAR, ...publicYears])].sort((a, b) => b - a);
	// Once it is public, creators see exactly what their visitors see.
	const saved = publicYears.includes(year) ? await readSavedRecap(user.id, year) : null;
	if (saved) return { ok: true as const, complete: true, recap: saved, isPublic: true, years, canVote, votes: await readVotes(user.id, year) };
	// Past years stay available only as public recaps.
	const shown = year === CLIPPED_YEAR || process.env.NODE_ENV === "development" ? year : CLIPPED_YEAR;
	const result = await readClippedRecap(creatorOf(user), input.timeZone, shown);
	return result.ok ? { ...result, isPublic: false, years, canVote, votes: await readVotes(user.id, shown) } : result;
}

/** Locks in the creator's votes. They count once, so this returns the ones that do. */
export async function lockInVotes(input: { year: number; votes: Answers }) {
	const votes = votesSchema.safeParse(input?.votes);
	if (!votes.success || !isRecapYear(input.year)) return { ok: false as const, code: "INVALID_INPUT" };
	const creator = await requireCreator();
	if (!creator.ok) return creator;
	return { ok: true as const, votes: await saveVotes(creator.user.id, input.year, votes.data as Answers) };
}

/** Publishing stores the recap as it is now, so the public page never reads someone's library. */
export async function setRecapPublic(input: { timeZone: string; year: number; isPublic: boolean }) {
	if (!input || typeof input.timeZone !== "string" || typeof input.isPublic !== "boolean" || !isRecapYear(input.year)) return { ok: false as const, code: "INVALID_INPUT" };
	const creator = await requireCreator();
	if (!creator.ok) return creator;
	const { user } = creator;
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
