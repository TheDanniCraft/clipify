"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { validateAdminAuth } from "@actions/auth";
import { getBaseUrl } from "@actions/utils";
import { writeAuditEvent } from "@/auth/audit";
import { closeAdminGift, createAdminGift, giftBlocker, listAdminGifts } from "@/server/gifts";
import { GIFT_MESSAGE_LENGTH } from "@lib/gifts";
import { isGiftTheme } from "@lib/giftThemes";

async function requireAdmin() {
	if (!(await validateAdminAuth(true))) throw new Error("UNAUTHORIZED");
	const { getAuthActorContext } = await import("@/auth/session");
	const actor = await getAuthActorContext();
	if (!actor) throw new Error("UNAUTHORIZED");
	return actor;
}
type Admin = Awaited<ReturnType<typeof requireAdmin>>;
const audit = (admin: Admin, action: string, giftId: string) => writeAuditEvent({ actorUserId: admin.authUserId, actorSessionId: admin.sessionId, targetType: "gift_link", targetId: giftId, actionClass: "gifts", action, outcome: "success", correlationId: randomUUID(), occurredAt: new Date() });

export type AdminGift = { id: string; url: string; senderName: string; months: number; uses: number; maxUses: number; expiresAt: string | null; requiresCard: boolean; status: "active" | "used" | "closed" };

export async function getAdminGifts(): Promise<AdminGift[]> {
	await requireAdmin();
	const [gifts, base] = await Promise.all([listAdminGifts(), getBaseUrl()]);
	return gifts.map((gift) => {
		const blocker = giftBlocker(gift);
		return { id: gift.id, url: new URL(`/gift/${gift.code}`, base).toString(), senderName: gift.senderName ?? "", months: gift.months, uses: gift.uses, maxUses: gift.maxUses, expiresAt: gift.expiresAt?.toISOString() ?? null, requiresCard: gift.requiresCard, status: !blocker ? "active" : blocker === "ALREADY_OPENED" ? "used" : "closed" };
	});
}

const newGift = z.object({
	senderName: z.string().trim().min(1).max(40),
	message: z.string().trim().max(GIFT_MESSAGE_LENGTH),
	theme: z.string().refine(isGiftTheme),
	months: z.number().int().min(1).max(12),
	maxUses: z.number().int().min(0).max(10_000),
	requiresCard: z.boolean(),
	expiresAt: z.iso
		.datetime()
		.nullable()
		.refine((value) => !value || new Date(value) > new Date()),
});
export type NewAdminGift = z.input<typeof newGift>;

export async function createAdminGiftAction(input: NewAdminGift): Promise<{ ok: true; gifts: AdminGift[] } | { ok: false; field: string }> {
	const admin = await requireAdmin();
	const parsed = newGift.safeParse(input);
	if (!parsed.success) return { ok: false, field: String(parsed.error.issues[0]?.path[0] ?? "") };
	const gift = await createAdminGift({ ...parsed.data, adminId: admin.user!.id, expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null });
	await audit(admin, "create", gift.id);
	return { ok: true, gifts: await getAdminGifts() };
}

export async function closeAdminGiftAction(id: string): Promise<AdminGift[]> {
	const admin = await requireAdmin();
	if (await closeAdminGift(z.uuid().parse(id))) await audit(admin, "close", id);
	return getAdminGifts();
}
