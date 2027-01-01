import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { requiredAuthSetting } from "@/auth/environment";
import { openGift } from "@/server/gifts";

/** The hidden field of the survey that says which Clipify account answered. */
export const SURVEY_ACCOUNT_FIELD = "clipify";
const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const isSame = (actual: Buffer, expected: Buffer) => actual.length === expected.length && timingSafeEqual(actual, expected);
const sign = (account: string) => createHmac("sha256", requiredAuthSetting("BETTER_AUTH_SECRET", "JWT_SECRET")).update(`clipify-feedback-survey:${account}`).digest();

/** The survey for one person. The signed account in it means nobody can answer in someone else's name. */
export function surveyLink(userId: string, surveyUrl = process.env.FEEDBACK_SURVEY_URL) {
	if (!surveyUrl) return null;
	const account = Buffer.from(userId, "utf8").toString("base64url");
	const url = new URL(surveyUrl);
	url.searchParams.set(SURVEY_ACCOUNT_FIELD, `${account}.${sign(account).toString("base64url")}`);
	return url.toString();
}

export function readSurveyAccount(token: unknown) {
	if (typeof token !== "string") return null;
	const [account, signature, ...rest] = token.split(".");
	if (!account || !signature || rest.length || !isSame(Buffer.from(signature, "base64url"), sign(account))) return null;
	return Buffer.from(account, "base64url").toString("utf8");
}

/** Formbricks signs its webhooks the Standard Webhooks way: "v1," and the HMAC of "id.timestamp.body". */
export function isSignedByFormbricks(body: string, headers: Headers, secret: string, now = new Date()) {
	const [id, timestamp, signatures] = ["webhook-id", "webhook-timestamp", "webhook-signature"].map((name) => headers.get(name));
	if (!id || !timestamp || !signatures || !(Math.abs(now.getTime() / 1000 - Number(timestamp)) <= SIGNATURE_TOLERANCE_SECONDS)) return false;
	const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64"))
		.update(`${id}.${timestamp}.${body}`)
		.digest();
	return signatures.split(" ").some((signature) => signature.startsWith("v1,") && isSame(Buffer.from(signature.slice(3), "base64"), expected));
}

/** Opens the survey's gift for the person who answered. The code of that gift never leaves the server, so there is no link to pass on. */
export async function thankForFeedback(userId: string, giftCode: string) {
	const result = await openGift(giftCode, userId);
	if (!result.ok && result.code === "NOT_FOUND") throw new Error("The gift in FEEDBACK_GIFT_CODE does not exist");
	return result;
}
