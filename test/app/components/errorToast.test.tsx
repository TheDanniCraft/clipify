import React from "react";
import { render } from "@testing-library/react";
import ErrorToast from "@/app/components/errorToast";

const addToast = jest.fn();

jest.mock("@lib/toast", () => ({ notify: (...args: unknown[]) => addToast(...args) }));

describe("components/ErrorToast", () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it("shows mapped state error with code", () => {
		render(<ErrorToast error='stateError' errorCode='ERR123' />);
		expect(addToast).toHaveBeenCalledTimes(1);
		const payload = addToast.mock.calls[0][0];
		expect(payload.title).toContain("State error");
		expect(payload.color).toBe("danger");
	});

	it("falls back to unknown error label", () => {
		render(<ErrorToast error='unexpected' errorCode='' />);
		const payload = addToast.mock.calls[0][0];
		expect(payload.title).toContain("Unknown error");
	});

	it("maps accountDisabled error label", () => {
		render(<ErrorToast error='accountDisabled' errorCode='' />);
		const payload = addToast.mock.calls[0][0];
		expect(payload.title).toContain("Account disabled");
		expect(String(payload.description?.props?.children?.[0] ?? payload.description)).toContain("Your account is currently disabled");
	});

	it("uses corrected unexpected title text", () => {
		render(<ErrorToast error='stateError' errorCode='' />);
		const payload = addToast.mock.calls[0][0];
		expect(payload.title).toContain("An unexpected error occurred");
	});

	it.each([
		["email_not_verified", "Verify your email on Twitch", "then sign in again"],
		["email_not_found", "Verify your email on Twitch", "then sign in again"],
		["account_not_linked", "Email already in use", "already belongs to another Clipify account"],
		["account_not_linked", "Email already in use", "Team members sign in with an email code first"],
	])("explains how to resolve %s", (error, title, guidance) => {
		render(<ErrorToast error={error} errorCode='' />);
		const payload = addToast.mock.calls[0][0];
		expect(payload.title).toBe(title);
		expect(render(payload.description).container.textContent).toContain(guidance);
	});

	it("does nothing when error is empty", () => {
		render(<ErrorToast error='' errorCode='' />);
		expect(addToast).not.toHaveBeenCalled();
	});
});
