/** @jest-environment node */
jest.mock("server-only", () => ({}));
jest.mock("next/navigation", () => ({
	redirect: (url: string) => {
		throw new Error(`redirect:${url}`);
	},
}));
const validateAuth = jest.fn();
jest.mock("@actions/auth", () => ({ validateAuth: () => validateAuth() }));
const ownsCreator = jest.fn();
jest.mock("@/auth/creator-ownership", () => ({ ownsCreator: (id: string) => ownsCreator(id) }));
const surveyLink = jest.fn();
jest.mock("@/server/feedback-survey", () => ({ surveyLink: (id: string) => surveyLink(id) }));

import Feedback from "@/app/feedback/page";

describe("feedback link", () => {
	beforeEach(() => {
		validateAuth.mockResolvedValue({ id: "1" });
		ownsCreator.mockResolvedValue(true);
		surveyLink.mockReturnValue("https://form.example.com/s/1?clipify=x");
	});

	it("opens the survey for the creator", async () => {
		await expect(Feedback()).rejects.toThrow("redirect:https://form.example.com/s/1?clipify=x");
	});

	it("asks people to sign in first and brings them back", async () => {
		validateAuth.mockResolvedValue(false);
		await expect(Feedback()).rejects.toThrow("redirect:/login?returnUrl=%2Ffeedback");
	});

	it("opens the dashboard for team members, admins and when there is no survey", async () => {
		ownsCreator.mockResolvedValueOnce(false);
		await expect(Feedback()).rejects.toThrow("redirect:/dashboard");
		validateAuth.mockResolvedValueOnce({ id: "1", adminView: {} });
		await expect(Feedback()).rejects.toThrow("redirect:/dashboard");
		surveyLink.mockReturnValueOnce(null);
		await expect(Feedback()).rejects.toThrow("redirect:/dashboard");
	});
});
