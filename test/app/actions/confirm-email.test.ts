/** @jest-environment node */
type Row = { value: string; expiresAt: Date };
const mockStore = new Map<string, Row>();
const mockAdapter = {
	findVerificationValue: jest.fn(async (id: string) => mockStore.get(id) ?? null),
	deleteVerificationByIdentifier: jest.fn(async (id: string) => void mockStore.delete(id)),
	createVerificationValue: jest.fn(async ({ identifier, value, expiresAt }: Row & { identifier: string }) => void mockStore.set(identifier, { value, expiresAt })),
	consumeVerificationValue: jest.fn(async (id: string) => {
		const row = mockStore.get(id) ?? null;
		mockStore.delete(id);
		return row;
	}),
};
const mockSession = jest.fn();
const mockSend = jest.fn();
const mockApply = jest.fn();
const mockLimit = jest.fn();
jest.mock("next/headers", () => ({ headers: async () => new Headers() }));
jest.mock("@/auth/config", () => ({
	auth: {
		api: { getSession: () => mockSession() },
		get $context() {
			return Promise.resolve({ internalAdapter: mockAdapter });
		},
	},
}));
jest.mock("better-auth/api", () => ({ APIError: class APIError extends Error {} }));
jest.mock("@/auth/providers/twitch-email-refresh", () => ({ approveEmailRefresh: jest.fn() }));
jest.mock("@/server/primary-twitch-account", () => ({ isPrimaryTwitchAccount: jest.fn() }));
jest.mock("@/server/confirm-contact-email", () => ({ applyConfirmedEmail: (...args: unknown[]) => mockApply(...args) }));
jest.mock("@/auth/transactional-mail", () => ({ sendAuthOtp: (...args: unknown[]) => mockSend(...args) }));
jest.mock("@/app/actions/rateLimit", () => ({ tryRateLimit: (...args: unknown[]) => mockLimit(...args) }));

import { confirmEmailWithCode, sendEmailConfirmationCode } from "@/app/actions/account-security";

const sentCode = () => mockSend.mock.calls.at(-1)![0].otp as string;
const wrongCode = () => (sentCode() === "000000" ? "000001" : "000000");

beforeEach(() => {
	jest.clearAllMocks();
	mockStore.clear();
	mockSession.mockResolvedValue({ user: { id: "login", email: "twitch-42@unconfirmed.invalid", emailVerified: false }, session: {} });
	mockLimit.mockResolvedValue({ success: true });
	mockApply.mockResolvedValue({ signIn: true });
});

test("sends a code that is only stored hashed and works once", async () => {
	await expect(sendEmailConfirmationCode(" Me@Example.com ")).resolves.toEqual({ success: true, signIn: false });
	expect(mockSend).toHaveBeenCalledWith({ email: "me@example.com", otp: expect.stringMatching(/^\d{6}$/), type: "email-verification" });
	expect([...mockStore.values()][0].value).not.toContain(`"${sentCode()}"`);
	await expect(confirmEmailWithCode(sentCode())).resolves.toEqual({ success: true, signIn: true });
	expect(mockApply).toHaveBeenCalledWith(expect.anything(), "login", "me@example.com");
	await expect(confirmEmailWithCode(sentCode())).resolves.toMatchObject({ success: false, code: "CODE_EXPIRED" });
	expect(mockApply).toHaveBeenCalledTimes(1);
});

test("stops after three wrong codes, even when the right one follows", async () => {
	await sendEmailConfirmationCode("me@example.com");
	for (const code of ["INVALID_CODE", "INVALID_CODE", "CODE_EXPIRED"]) await expect(confirmEmailWithCode(wrongCode())).resolves.toMatchObject({ success: false, code });
	await expect(confirmEmailWithCode(sentCode())).resolves.toMatchObject({ success: false, code: "CODE_EXPIRED" });
	expect(mockApply).not.toHaveBeenCalled();
});

test("does not accept a code after its time, or one another request already used", async () => {
	await sendEmailConfirmationCode("me@example.com");
	mockAdapter.consumeVerificationValue.mockResolvedValueOnce(null);
	await expect(confirmEmailWithCode(sentCode())).resolves.toMatchObject({ code: "CODE_EXPIRED" });
	for (const row of mockStore.values()) row.expiresAt = new Date(0);
	await expect(confirmEmailWithCode(sentCode())).resolves.toMatchObject({ code: "CODE_EXPIRED" });
	expect(mockApply).not.toHaveBeenCalled();
});

test("refuses invalid and stand-in addresses, too many requests and logins that cannot confirm", async () => {
	for (const email of ["nonsense", "twitch-42@unconfirmed.invalid"]) await expect(sendEmailConfirmationCode(email)).resolves.toMatchObject({ code: "INVALID_EMAIL" });
	mockLimit.mockResolvedValueOnce({ success: false });
	await expect(sendEmailConfirmationCode("me@example.com")).resolves.toMatchObject({ code: "RATE_LIMITED" });
	for (const session of [null, { user: { id: "login", email: "me@example.com", emailVerified: true }, session: {} }]) {
		mockSession.mockResolvedValue(session);
		await expect(sendEmailConfirmationCode("new@example.com")).resolves.toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
		await expect(confirmEmailWithCode("123456")).resolves.toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
	}
	expect(mockSend).not.toHaveBeenCalled();
});
