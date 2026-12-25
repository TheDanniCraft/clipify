/** @jest-environment node */
let admin: { id: string } | false;
const create = jest.fn();
const close = jest.fn();
const list = jest.fn();
const audit = jest.fn();
jest.mock("@actions/auth", () => ({ validateAdminAuth: async () => admin }));
jest.mock("@/auth/session", () => ({ getAuthActorContext: async () => ({ authUserId: "auth-1", sessionId: "session-1", user: { id: "admin" } }) }));
jest.mock("@actions/utils", () => ({ getBaseUrl: async () => new URL("https://clipify.us") }));
jest.mock("@/auth/audit", () => ({ writeAuditEvent: (...args: unknown[]) => audit(...args) }));
jest.mock("@/server/gifts", () => ({ createAdminGift: (...args: unknown[]) => create(...args), closeAdminGift: (...args: unknown[]) => close(...args), listAdminGifts: () => list(), giftBlocker: (gift: { blocker: string | null }) => gift.blocker }));

import { closeAdminGiftAction, createAdminGiftAction, getAdminGifts } from "@actions/giftsAdmin";

const input = { senderName: " Daniel ", message: "", theme: "classic" as const, months: 1, maxUses: 500, expiresAt: null, requiresCard: false };
const id = "7d2f6e0a-3f0b-4d56-9d0f-0a7a3d1f2b11";
const row = { id, code: "ABCD-EFGH-JKMN", senderName: "Daniel", months: 1, uses: 2, maxUses: 500, expiresAt: null, requiresCard: false, blocker: null };

describe("admin gift links", () => {
	beforeEach(() => {
		jest.resetAllMocks();
		admin = { id: "admin" };
		create.mockResolvedValue({ id });
		list.mockResolvedValue([row]);
	});

	it("refuses everyone else", async () => {
		admin = false;
		await expect(getAdminGifts()).rejects.toThrow("UNAUTHORIZED");
		await expect(createAdminGiftAction(input)).rejects.toThrow("UNAUTHORIZED");
		await expect(closeAdminGiftAction(id)).rejects.toThrow("UNAUTHORIZED");
		expect(create).not.toHaveBeenCalled();
		expect(close).not.toHaveBeenCalled();
	});

	it("creates a link and records who did it", async () => {
		expect(await createAdminGiftAction(input)).toMatchObject({ ok: true, gifts: [{ url: "https://clipify.us/gift/ABCD-EFGH-JKMN", status: "active" }] });
		expect(create).toHaveBeenCalledWith({ ...input, senderName: "Daniel", adminId: "admin" });
		expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "create", targetId: id, actorUserId: "auth-1" }));
	});

	it("accepts 0 as no limit", async () => {
		expect(await createAdminGiftAction({ ...input, maxUses: 0 })).toMatchObject({ ok: true });
		expect(create).toHaveBeenCalledWith(expect.objectContaining({ maxUses: 0 }));
	});

	it.each([
		["senderName", { senderName: " " }],
		["message", { message: "x".repeat(201) }],
		["theme", { theme: "No such theme" }],
		["months", { months: 13 }],
		["maxUses", { maxUses: -1 }],
		["expiresAt", { expiresAt: "2020-01-01T00:00:00.000Z" }],
	])("names the wrong field: %s", async (field, change) => {
		expect(await createAdminGiftAction({ ...input, ...change })).toEqual({ ok: false, field });
		expect(create).not.toHaveBeenCalled();
	});

	it("ends a link, and shows the state of each one", async () => {
		close.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
		list.mockResolvedValue([
			{ ...row, blocker: "ENDED" },
			{ ...row, blocker: "ALREADY_OPENED", expiresAt: new Date("2027-01-01T00:00:00Z") },
		]);
		expect(await closeAdminGiftAction(id)).toMatchObject([{ status: "closed" }, { status: "used", expiresAt: "2027-01-01T00:00:00.000Z" }]);
		await closeAdminGiftAction(id);
		expect(audit).toHaveBeenCalledTimes(1);
	});
});
