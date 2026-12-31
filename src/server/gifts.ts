import "server-only";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db, type QueryClient } from "@/db/client";
import { entitlementGrantsTable, giftLinksTable, giftOpeningsTable, usersTable } from "@/db/schema";
import { grantAccessEndsAt } from "@/server/entitlements/grant-period";
import { queueGrantEmails } from "@/server/notifications/benefit-events";
import { type FreeGift, type GiftPeriod, type OpenGiftProblem } from "@lib/gifts";
import { hasActiveAgencyAllocation } from "@lib/entitlements";
import { Entitlement, EntitlementGrantSource, Plan } from "@types";

export type GiftLink = typeof giftLinksTable.$inferSelect;
/** What the sender chose before the present was packed. */
type Wrapping = { theme: string; message: string };
type OpenResult = { ok: true; period: GiftPeriod | null } | { ok: false; code: OpenGiftProblem };

// No letters or digits that are easy to mix up when someone reads a code aloud.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const createCode = () => Array.from({ length: 12 }, (_, index) => (index && index % 4 === 0 ? "-" : "") + ALPHABET[randomInt(ALPHABET.length)]).join("");
const toPeriod = (startsAt: Date, endsAt: Date): GiftPeriod => ({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() });

/** Calendar months later; January 31 plus one month is the last day of February. */
export function addMonths(date: Date, months: number) {
	const end = new Date(date);
	end.setUTCMonth(end.getUTCMonth() + months);
	if (end.getUTCDate() !== date.getUTCDate()) end.setUTCDate(0);
	return end;
}

/** Why nobody can open a gift right now, or null when it is ready. */
export function giftBlocker(gift: Pick<GiftLink, "revokedAt" | "expiresAt" | "paidAt" | "uses" | "maxUses">, now = new Date()): "ENDED" | "NOT_PAID" | "ALREADY_OPENED" | null {
	if (gift.revokedAt) return "ENDED";
	if (!gift.paidAt) return "NOT_PAID";
	if (gift.maxUses > 0 && gift.uses >= gift.maxUses) return "ALREADY_OPENED";
	return gift.expiresAt && gift.expiresAt <= now ? "ENDED" : null;
}

export async function findGift(code: string) {
	const [row] = await db.select({ gift: giftLinksTable, username: usersTable.username }).from(giftLinksTable).leftJoin(usersTable, eq(usersTable.id, giftLinksTable.senderId)).where(eq(giftLinksTable.code, code.trim().toUpperCase())).limit(1);
	return row ? { ...row.gift, sender: row.gift.senderName ?? row.username ?? "A friend" } : null;
}

/** What someone got from this link, or null when they haven't opened it. A saved gift has not started yet. */
export async function findOpening(giftId: string, recipientId: string): Promise<{ isSaved: boolean; period: GiftPeriod | null } | null> {
	const [opening] = await db
		.select({ startedAt: giftOpeningsTable.startedAt, startsAt: entitlementGrantsTable.startsAt, endsAt: entitlementGrantsTable.endsAt })
		.from(giftOpeningsTable)
		.leftJoin(entitlementGrantsTable, eq(entitlementGrantsTable.id, giftOpeningsTable.grantId))
		.where(and(eq(giftOpeningsTable.giftId, giftId), eq(giftOpeningsTable.userId, recipientId)))
		.limit(1);
	return opening ? { isSaved: !opening.startedAt, period: opening.startsAt && opening.endsAt ? toPeriod(opening.startsAt, opening.endsAt) : null } : null;
}

const freeGiftFilter = (userId: string, now: Date) => and(eq(entitlementGrantsTable.entitlement, Entitlement.FreeGift), isNull(entitlementGrantsTable.revokedAt), lte(entitlementGrantsTable.startsAt, now), or(isNull(entitlementGrantsTable.endsAt), gt(entitlementGrantsTable.endsAt, now)), or(eq(entitlementGrantsTable.userId, userId), isNull(entitlementGrantsTable.userId)));
type FreeGiftGrant = Pick<typeof entitlementGrantsTable.$inferSelect, "id" | "gift">;
const toFreeGift = ({ id, gift }: FreeGiftGrant): FreeGift => ({ id, months: Math.min(Math.max(Math.trunc(gift?.months ?? 1) || 1, 1), 12) });

/** The free gifts someone can still give. One entitlement covers one person, or everyone when it names nobody. */
export async function listFreeGifts(userId: string, now = new Date()): Promise<FreeGift[]> {
	const grants = await db
		.select({ id: entitlementGrantsTable.id, gift: entitlementGrantsTable.gift })
		.from(entitlementGrantsTable)
		.leftJoin(giftLinksTable, and(eq(giftLinksTable.grantId, entitlementGrantsTable.id), eq(giftLinksTable.senderId, userId)))
		.where(and(freeGiftFilter(userId, now), isNull(giftLinksTable.id)))
		.orderBy(asc(entitlementGrantsTable.startsAt), asc(entitlementGrantsTable.id));
	const needsPlan = grants.some(({ gift }) => gift?.plan);
	const plan = needsPlan ? await planOf(userId, db) : null;
	return grants.filter(({ gift }) => !gift?.plan || gift.plan === plan).map(toFreeGift);
}

/** Uses up a free gift and makes its link. A second click gets the same link again. */
export async function redeemFreeGift(userId: string, grantId: string, wrapping: Wrapping, now = new Date()): Promise<GiftLink | null> {
	return db.transaction(async (tx) => {
		// The lock keeps the entitlement from being removed while its link is made.
		const [grant] = await tx
			.select({ id: entitlementGrantsTable.id, gift: entitlementGrantsTable.gift })
			.from(entitlementGrantsTable)
			.where(and(eq(entitlementGrantsTable.id, grantId), freeGiftFilter(userId, now)))
			.for("share")
			.limit(1);
		if (!grant || (grant.gift?.plan && grant.gift.plan !== (await planOf(userId, tx)))) return null;
		const { months } = toFreeGift(grant);
		await tx
			.insert(giftLinksTable)
			.values({ code: createCode(), kind: "free", senderId: userId, months, theme: wrapping.theme, message: wrapping.message || null, grantId, paidAt: now })
			.onConflictDoNothing({ target: [giftLinksTable.grantId, giftLinksTable.senderId] });
		const [link] = await tx
			.select()
			.from(giftLinksTable)
			.where(and(eq(giftLinksTable.grantId, grantId), eq(giftLinksTable.senderId, userId)))
			.limit(1);
		return link ?? null;
	});
}

/** Closes the links of a free gift whose entitlement was removed. A gift that is already open stays with its friend. */
export async function closeFreeGift(grantId: string, now: Date, client: QueryClient) {
	await client
		.update(giftLinksTable)
		.set({ revokedAt: now, updatedAt: now })
		.where(and(eq(giftLinksTable.grantId, grantId), eq(giftLinksTable.uses, 0), isNull(giftLinksTable.revokedAt)));
}

/** Everything someone can give or has given. Never says who opened it, and leaves out admin links and unfinished checkouts. */
export async function listSentGifts(senderId: string) {
	return db
		.select({ code: giftLinksTable.code, months: giftLinksTable.months, kind: giftLinksTable.kind, uses: giftLinksTable.uses, message: giftLinksTable.message, theme: giftLinksTable.theme })
		.from(giftLinksTable)
		.where(and(eq(giftLinksTable.senderId, senderId), or(eq(giftLinksTable.kind, "free"), eq(giftLinksTable.kind, "bought")), isNotNull(giftLinksTable.paidAt), isNull(giftLinksTable.revokedAt)))
		.orderBy(asc(giftLinksTable.uses), desc(giftLinksTable.createdAt));
}

/** Gives an unopened gift a new link, and the old one stops working. A friend who opens the old one first keeps the gift. */
export async function replaceGiftLink(senderId: string, code: string, now = new Date()): Promise<GiftLink | null> {
	const [gift] = await db
		.update(giftLinksTable)
		.set({ code: createCode(), updatedAt: now })
		.where(and(eq(giftLinksTable.code, code), eq(giftLinksTable.senderId, senderId), inArray(giftLinksTable.kind, ["free", "bought"]), eq(giftLinksTable.uses, 0), isNotNull(giftLinksTable.paidAt), isNull(giftLinksTable.revokedAt)))
		.returning();
	return gift ?? null;
}

/** Reserves the link for a gift that is about to be paid. It stays closed until Creem confirms the payment. */
export async function createUnpaidGift(senderId: string, months: number, { theme, message }: Wrapping) {
	const [gift] = await db
		.insert(giftLinksTable)
		.values({ code: createCode(), kind: "bought", senderId, months, theme, message: message || null })
		.returning();
	return gift;
}

export async function markGiftPaid(payment: { giftId: string | null; checkoutId: string; orderId: string | null }, now: Date) {
	const [gift] = payment.giftId
		? await db
				.update(giftLinksTable)
				.set({ paidAt: sql`coalesce(${giftLinksTable.paidAt}, ${now.toISOString()}::timestamptz)`, creemCheckoutId: payment.checkoutId, creemOrderId: payment.orderId, updatedAt: new Date() })
				.where(and(eq(giftLinksTable.id, payment.giftId), eq(giftLinksTable.kind, "bought")))
				.returning({ id: giftLinksTable.id })
		: [];
	if (!gift) throw new Error(`Creem checkout ${payment.checkoutId} paid for a gift that doesn't exist`);
}

/** A full refund closes the link and ends the Pro time that came from it. */
export async function takeBackRefundedGift(refund: { checkoutId: string | null; orderId: string | null; isFull: boolean }, now = new Date()) {
	const matches = [refund.checkoutId ? eq(giftLinksTable.creemCheckoutId, refund.checkoutId) : null, refund.orderId ? eq(giftLinksTable.creemOrderId, refund.orderId) : null].filter((match) => match !== null);
	if (!refund.isFull || !matches.length) return;
	await db.transaction(async (tx) => {
		const [gift] = await tx
			.update(giftLinksTable)
			.set({ revokedAt: now, updatedAt: now })
			.where(and(or(...matches), isNull(giftLinksTable.revokedAt)))
			.returning({ id: giftLinksTable.id });
		if (!gift) return;
		const openings = await tx.select({ grantId: giftOpeningsTable.grantId }).from(giftOpeningsTable).where(eq(giftOpeningsTable.giftId, gift.id));
		const grantIds = openings.flatMap(({ grantId }) => grantId ?? []);
		if (grantIds.length)
			await tx
				.update(entitlementGrantsTable)
				.set({ revokedAt: now, updatedAt: now })
				.where(and(inArray(entitlementGrantsTable.id, grantIds), isNull(entitlementGrantsTable.revokedAt)));
		await tx.delete(giftOpeningsTable).where(eq(giftOpeningsTable.giftId, gift.id));
	});
}

export async function createAdminGift(input: { adminId: string; senderName: string; message: string; theme: string; months: number; maxUses: number; expiresAt: Date | null; requiresCard: boolean }) {
	const [gift] = await db
		.insert(giftLinksTable)
		.values({ code: createCode(), kind: "admin", senderId: input.adminId, senderName: input.senderName, message: input.message || null, theme: input.theme, months: input.months, maxUses: input.maxUses, expiresAt: input.expiresAt, requiresCard: input.requiresCard, paidAt: new Date() })
		.returning();
	return gift;
}

export async function listAdminGifts() {
	return db.select().from(giftLinksTable).where(eq(giftLinksTable.kind, "admin")).orderBy(desc(giftLinksTable.createdAt)).limit(100);
}

/** Closes an admin link. People who already opened it keep their Pro time. */
export async function closeAdminGift(id: string, now = new Date()) {
	const closed = await db
		.update(giftLinksTable)
		.set({ revokedAt: now, updatedAt: now })
		.where(and(eq(giftLinksTable.id, id), eq(giftLinksTable.kind, "admin"), isNull(giftLinksTable.revokedAt)))
		.returning({ id: giftLinksTable.id });
	return closed.length > 0;
}

/** When all other free Pro access has ended, so no gifted day overlaps it. Null when that access has no end. */
async function giftStart(recipientId: string, now: Date, client: QueryClient) {
	const grants = await client
		.select({ source: entitlementGrantsTable.source, entitlement: entitlementGrantsTable.entitlement, endsAt: entitlementGrantsTable.endsAt })
		.from(entitlementGrantsTable)
		.where(and(eq(entitlementGrantsTable.entitlement, Entitlement.ProAccess), isNull(entitlementGrantsTable.revokedAt), or(eq(entitlementGrantsTable.userId, recipientId), isNull(entitlementGrantsTable.userId)), or(isNull(entitlementGrantsTable.endsAt), gt(entitlementGrantsTable.endsAt, new Date(now.getTime() - 30 * 86_400_000)))));
	let start = now;
	for (const grant of grants) {
		const end = grantAccessEndsAt(grant);
		if (!end) return null;
		if (end > start) start = end;
	}
	return start;
}

/** When everyone has the same free gift to give, each person can open only one of them. */
async function hasOpenedSameFreeGift(grantId: string | null, recipientId: string, client: QueryClient) {
	if (!grantId) return false;
	const [opened] = await client
		.select({ id: giftLinksTable.id })
		.from(giftOpeningsTable)
		.innerJoin(giftLinksTable, eq(giftLinksTable.id, giftOpeningsTable.giftId))
		.where(and(eq(giftOpeningsTable.userId, recipientId), eq(giftLinksTable.grantId, grantId)))
		.limit(1);
	return Boolean(opened);
}

/** One gift at a time per person, so two gifts line up instead of overlapping. */
const lockRecipient = (recipientId: string, client: QueryClient) => client.execute(sql`select pg_advisory_xact_lock(hashtext(${`gift:${recipientId}`}))`);

async function findProblem(gift: GiftLink | undefined, recipientId: string, now: Date, client: QueryClient): Promise<OpenGiftProblem | null> {
	if (!gift) return "NOT_FOUND";
	if (gift.kind !== "admin" && gift.senderId === recipientId) return "OWN_GIFT";
	const [earlier] = await client
		.select({ giftId: giftOpeningsTable.giftId })
		.from(giftOpeningsTable)
		.where(and(eq(giftOpeningsTable.giftId, gift.id), eq(giftOpeningsTable.userId, recipientId)))
		.limit(1);
	if (earlier) return "ONE_PER_PERSON";
	const blocker = giftBlocker(gift, now);
	if (blocker) return blocker;
	return (await hasOpenedSameFreeGift(gift.grantId, recipientId, client)) ? "ONE_PER_PERSON" : null;
}

const planOf = async (userId: string, client: QueryClient) => (await client.select({ plan: usersTable.plan }).from(usersTable).where(eq(usersTable.id, userId)).limit(1))[0]?.plan;

/** People who pay, have Pro through an agency, or have free Pro without an end keep gifts for when that ends. They never need a card. */
export const savesGifts = async (userId: string, now = new Date(), client: QueryClient = db) => (await planOf(userId, client)) === Plan.Pro || (await hasActiveAgencyAllocation(userId, now, client)) || !(await giftStart(userId, now, client));

async function grantGift(gift: GiftLink, recipientId: string, startsAt: Date, now: Date, client: QueryClient) {
	const [sender] = gift.senderName || !gift.senderId ? [] : await client.select({ username: usersTable.username }).from(usersTable).where(eq(usersTable.id, gift.senderId)).limit(1);
	const endsAt = addMonths(startsAt, gift.months);
	const [grant] = await client
		.insert(entitlementGrantsTable)
		.values({ userId: recipientId, entitlement: Entitlement.ProAccess, source: EntitlementGrantSource.Promo, reason: `A present from ${gift.senderName ?? sender?.username ?? "a friend"}`, externalReference: `gift:${gift.id}:${recipientId}`, startsAt, endsAt, createdAt: now, updatedAt: now })
		.returning();
	await queueGrantEmails(grant, client);
	return { grantId: grant.id, period: toPeriod(startsAt, endsAt) };
}

export async function openGift(code: string, recipientId: string, now = new Date()): Promise<OpenResult> {
	return db.transaction(async (tx) => {
		await lockRecipient(recipientId, tx);
		// The row lock keeps the number of uses right when many people open the same link.
		const [gift] = await tx.select().from(giftLinksTable).where(eq(giftLinksTable.code, code.trim().toUpperCase())).for("update").limit(1);
		const problem = await findProblem(gift, recipientId, now, tx);
		if (problem) return { ok: false as const, code: problem };

		const startsAt = (await savesGifts(recipientId, now, tx)) ? null : await giftStart(recipientId, now, tx);
		if (startsAt && gift.requiresCard) return { ok: false as const, code: "FAILED" as const };
		const granted = !startsAt ? null : await grantGift(gift, recipientId, startsAt, now, tx);
		await tx.insert(giftOpeningsTable).values({ giftId: gift.id, userId: recipientId, openedAt: now, grantId: granted?.grantId ?? null, startedAt: granted ? now : null });
		await tx
			.update(giftLinksTable)
			.set({ uses: gift.uses + 1, updatedAt: now })
			.where(eq(giftLinksTable.id, gift.id));
		return { ok: true as const, period: granted?.period ?? null };
	});
}

/** Starts the gifts someone saved while they had other Pro. Called when their paid plan ends, and regularly for everyone else. */
export async function startSavedGifts(userId: string, now = new Date()) {
	await db.transaction(async (tx) => {
		await lockRecipient(userId, tx);
		const saved = await tx
			.select({ gift: giftLinksTable })
			.from(giftOpeningsTable)
			.innerJoin(giftLinksTable, eq(giftLinksTable.id, giftOpeningsTable.giftId))
			.where(and(eq(giftOpeningsTable.userId, userId), isNull(giftOpeningsTable.startedAt)))
			.orderBy(asc(giftOpeningsTable.openedAt));
		if (!saved.length || (await savesGifts(userId, now, tx))) return;
		for (const { gift } of saved) {
			const startsAt = await giftStart(userId, now, tx);
			if (!startsAt) return;
			const { grantId } = await grantGift(gift, userId, startsAt, now, tx);
			await tx
				.update(giftOpeningsTable)
				.set({ grantId, startedAt: now })
				.where(and(eq(giftOpeningsTable.giftId, gift.id), eq(giftOpeningsTable.userId, userId)));
		}
	});
}

/** Catches saved gifts whose billing event was missed, for example while Clipify was restarting. */
export async function startDueSavedGifts(now = new Date()) {
	const due = await db
		.selectDistinct({ userId: giftOpeningsTable.userId })
		.from(giftOpeningsTable)
		.innerJoin(usersTable, eq(usersTable.id, giftOpeningsTable.userId))
		.where(and(isNull(giftOpeningsTable.startedAt), eq(usersTable.plan, Plan.Free)))
		.limit(100);
	for (const { userId } of due) await startSavedGifts(userId, now);
}

/** Creem accepts no longer trial. */
const MAX_TRIAL_DAYS = 400;

/** Checks a gift that needs a card before its checkout opens. Someone who already has Pro opens it without one. The trial also covers free Pro time that is still running, so nobody pays before both are used up. */
export async function checkCardGift(code: string, recipientId: string, now = new Date()): Promise<{ ok: true; gift: GiftLink; trialDays: number } | { ok: false; code: OpenGiftProblem }> {
	const [gift] = await db.select().from(giftLinksTable).where(eq(giftLinksTable.code, code.trim().toUpperCase())).limit(1);
	const problem = await findProblem(gift, recipientId, now, db);
	if (problem) return { ok: false, code: problem };
	const startsAt = (await savesGifts(recipientId, now)) ? null : await giftStart(recipientId, now, db);
	if (!startsAt) return { ok: false, code: "ALREADY_PRO" };
	const freeDaysLeft = Math.ceil((startsAt.getTime() - now.getTime()) / 86_400_000);
	return { ok: true, gift, trialDays: Math.min(freeDaysLeft + gift.months * 30, MAX_TRIAL_DAYS) };
}

/** Counts a card gift once Creem confirms its checkout. The Pro time comes from the subscription's trial. */
export async function recordCardGift(giftId: string, userId: string, now: Date) {
	await db.transaction(async (tx) => {
		const added = await tx.insert(giftOpeningsTable).values({ giftId, userId, openedAt: now, startedAt: now }).onConflictDoNothing().returning({ giftId: giftOpeningsTable.giftId });
		if (added.length)
			await tx
				.update(giftLinksTable)
				.set({ uses: sql`${giftLinksTable.uses} + 1`, updatedAt: new Date() })
				.where(eq(giftLinksTable.id, giftId));
	});
}
