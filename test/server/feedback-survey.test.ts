/** @jest-environment node */
import { createHmac } from "node:crypto";

jest.mock("server-only", () => ({}));
const openGift = jest.fn();
jest.mock("@/server/gifts", () => ({ openGift: (...args: unknown[]) => openGift(...args) }));
const captureUnexpectedError = jest.fn();
jest.mock("@lib/sentryServer", () => ({ captureUnexpectedError: (...args: unknown[]) => captureUnexpectedError(...args) }));

import { POST } from "@/app/api/feedback/route";
import { readSurveyAccount, surveyLink } from "@/server/feedback-survey";

const SURVEY = "https://form.example.com/s/survey1?lang=en";
const SECRET = `whsec_${Buffer.from("a-test-secret").toString("base64")}`;
const original = { ...process.env };
const token = (userId: string) => new URL(surveyLink(userId, SURVEY)!).searchParams.get("clipify")!;
const finished = (account?: string) => ({ webhookId: "w1", event: "responseFinished", data: { id: "r1", finished: true, data: { missing: "More themes", ...(account ? { clipify: account } : {}) } } });

function call(payload: unknown, { secret = SECRET, sentAt = Date.now(), signedBody }: { secret?: string; sentAt?: number; signedBody?: string } = {}) {
	const body = typeof payload === "string" ? payload : JSON.stringify(payload);
	const timestamp = String(Math.floor(sentAt / 1000));
	const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
		.update(`msg_1.${timestamp}.${signedBody ?? body}`)
		.digest("base64");
	return POST(new Request("https://clipify.us/api/feedback", { method: "POST", body, headers: { "webhook-id": "msg_1", "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` } }));
}

describe("feedback survey", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		openGift.mockResolvedValue({ ok: true, period: null });
		Object.assign(process.env, { BETTER_AUTH_SECRET: "test-auth-secret-with-at-least-32-characters", FORMBRICKS_WEBHOOK_SECRET: SECRET, FEEDBACK_GIFT_CODE: "ABCD-EFGH-JKMN" });
	});
	afterAll(() => {
		process.env = original;
	});

	it("puts the signed account into the survey link and keeps the rest of the link", () => {
		const link = new URL(surveyLink("843207020", SURVEY)!);
		expect(link.origin + link.pathname).toBe("https://form.example.com/s/survey1");
		expect(link.searchParams.get("lang")).toBe("en");
		expect(readSurveyAccount(link.searchParams.get("clipify"))).toBe("843207020");
		expect(link.toString()).not.toContain("ABCD-EFGH-JKMN");
	});

	it("has no survey without a configured link", () => {
		delete process.env.FEEDBACK_SURVEY_URL;
		expect(surveyLink("1")).toBeNull();
	});

	it("does not accept an account that Clipify did not sign", () => {
		const [, signature] = token("1").split(".");
		for (const forged of [`${Buffer.from("2").toString("base64url")}.${signature}`, "2", "", `${token("1")}.x`, undefined, 5]) expect(readSurveyAccount(forged)).toBeNull();
	});

	it("opens the gift for the account that answered", async () => {
		const response = await call(finished(token("843207020")));
		expect(await response.json()).toEqual({ thanked: true });
		expect(openGift).toHaveBeenCalledTimes(1);
		expect(openGift).toHaveBeenCalledWith("ABCD-EFGH-JKMN", "843207020");
	});

	it("accepts a second answer without another gift", async () => {
		openGift.mockResolvedValue({ ok: false, code: "ONE_PER_PERSON" });
		const response = await call(finished(token("1")));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ thanked: false });
	});

	it("rejects calls that Formbricks did not sign, changed bodies and old calls", async () => {
		const answer = finished(token("1"));
		const wrongSecret = `whsec_${Buffer.from("another-secret").toString("base64")}`;
		expect((await call(answer, { secret: wrongSecret })).status).toBe(401);
		expect((await call(answer, { signedBody: JSON.stringify(finished(token("2"))) })).status).toBe(401);
		expect((await call(answer, { sentAt: Date.now() - 10 * 60_000 })).status).toBe(401);
		expect((await POST(new Request("https://clipify.us/api/feedback", { method: "POST", body: JSON.stringify(answer) }))).status).toBe(401);
		expect(openGift).not.toHaveBeenCalled();
	});

	it("gives nothing for unfinished answers, forged accounts and answers without an account", async () => {
		for (const payload of [{ ...finished(token("1")), event: "responseCreated" }, finished("MQ.forged"), finished(), "not json"]) expect((await call(payload)).status).toBe(200);
		expect(openGift).not.toHaveBeenCalled();
	});

	it("answers the connection test before the secret exists, and asks for a retry on real answers", async () => {
		delete process.env.FORMBRICKS_WEBHOOK_SECRET;
		expect((await call({ event: "testEndpoint" })).status).toBe(200);
		expect((await call(finished(token("1")))).status).toBe(503);
		expect(openGift).not.toHaveBeenCalled();
	});

	it("lets Formbricks retry when the gift is missing or the database is down", async () => {
		openGift.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" }).mockRejectedValueOnce(new Error("database down"));
		expect((await call(finished(token("1")))).status).toBe(500);
		expect((await call(finished(token("1")))).status).toBe(500);
		expect(captureUnexpectedError).toHaveBeenCalledTimes(2);
	});
});
