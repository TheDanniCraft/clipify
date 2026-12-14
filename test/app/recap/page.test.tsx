/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";

const validateAuth = jest.fn();
const ownsCreator = jest.fn();
const readPublicYears = jest.fn();
const redirect = jest.fn((url: string) => {
	throw new Error(url);
});
jest.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));
jest.mock("@actions/auth", () => ({ validateAuth: () => validateAuth() }));
jest.mock("@/auth/creator-ownership", () => ({ ownsCreator: (id: string) => ownsCreator(id) }));
jest.mock("@/server/clipped", () => ({ readPublicYears: (id: string) => readPublicYears(id) }));
jest.mock("@components/clipped/clippedExperience", () => ({ __esModule: true, default: ({ creatorId }: { creatorId: string }) => <div>recap of {creatorId}</div> }));

import RecapPage from "@/app/recap/page";

const open = async () => render(await RecapPage({ searchParams: Promise.resolve({}) }));

describe("/recap", () => {
	beforeEach(() => {
		validateAuth.mockResolvedValue({ id: "me", username: "Nova" });
		ownsCreator.mockResolvedValue(true);
		readPublicYears.mockResolvedValue([]);
	});

	it("opens for the creator", async () => {
		await open();
		expect(screen.getByText("recap of me")).toBeTruthy();
	});

	it("tells a team member that it is private, with a way back", async () => {
		ownsCreator.mockResolvedValue(false);
		await open();
		expect(screen.queryByText("recap of me")).toBeNull();
		expect(screen.getByRole("heading").textContent).toBe("Nova's recap is still private");
		expect(screen.getByRole("link", { name: "Back to dashboard" }).getAttribute("href")).toBe("/dashboard");
	});

	it("leads a team member to the public recap once there is one", async () => {
		ownsCreator.mockResolvedValue(false);
		readPublicYears.mockResolvedValue([2026]);
		await expect(open()).rejects.toThrow("/recap/Nova");
	});

	it("opens for an admin who views the account, and asks visitors to sign in", async () => {
		ownsCreator.mockResolvedValue(false);
		validateAuth.mockResolvedValue({ id: "me", username: "Nova", adminView: { active: true } });
		await open();
		expect(screen.getByText("recap of me")).toBeTruthy();
		validateAuth.mockResolvedValue(false);
		await expect(open()).rejects.toThrow("/login?returnUrl=%2Frecap");
	});
});
