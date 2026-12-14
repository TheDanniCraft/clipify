import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ConfirmEmailModal from "@components/confirmEmailModal";

const getStatus = jest.fn();
const sendCode = jest.fn();
const confirmCode = jest.fn();
jest.mock("@/app/actions/account-security", () => ({ getAccountEmailStatus: () => getStatus(), sendEmailConfirmationCode: (email: string) => sendCode(email), confirmEmailWithCode: (code: string) => confirmCode(code) }));
jest.mock("@components/controlledModal", () => ({ __esModule: true, default: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div role='dialog'>{children}</div> : null) }));
jest.mock("@heroui/react", () => {
	const InputOTP = Object.assign(({ value, onChange }: { value: string; onChange: (value: string) => void }) => <input aria-label='Code' value={value} onChange={(event) => onChange(event.target.value)} />, { Group: () => null, Slot: () => null });
	const { createContext, useContext } = jest.requireActual<typeof import("react")>("react");
	const Value = createContext<{ value: string; onChange: (value: string) => void }>({ value: "", onChange: () => undefined });
	const TextField = ({ value, onChange, children }: { value: string; onChange: (value: string) => void; children: React.ReactNode }) => <Value.Provider value={{ value, onChange }}>{children}</Value.Provider>;
	const Field = ({ placeholder }: { placeholder: string }) => {
		const { value, onChange } = useContext(Value);
		return <input placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />;
	};
	return new Proxy(jest.requireActual("@heroui/react"), { get: (library, name) => ({ InputOTP, TextField, Input: Field })[name as string] ?? library[name] });
});

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const onClose = jest.fn();
const onConfirmed = jest.fn();

beforeEach(() => {
	jest.clearAllMocks();
	getStatus.mockResolvedValue({ email: "me@example.com", confirmed: false, signIn: false });
	sendCode.mockResolvedValue({ success: true, signIn: false });
	confirmCode.mockResolvedValue({ success: true, signIn: true });
	render(<ConfirmEmailModal isOpen onClose={onClose} onConfirmed={onConfirmed} />);
});

async function requestCode() {
	await waitFor(() => expect(screen.getByPlaceholderText("you@example.com")).toHaveValue("me@example.com"));
	press("Send code");
	await screen.findByText("Enter the code we sent to me@example.com.");
}

test("confirms the address Twitch reported", async () => {
	await requestCode();
	expect(sendCode).toHaveBeenCalledWith("me@example.com");
	fireEvent.change(screen.getByLabelText("Code"), { target: { value: "123456" } });
	press("Confirm email");
	await waitFor(() => expect(onConfirmed).toHaveBeenCalledWith({ signIn: true }));
	expect(confirmCode).toHaveBeenCalledWith("123456");
});

test("empties the code after a wrong one, and asks for a new code once it expired", async () => {
	await requestCode();
	confirmCode.mockResolvedValueOnce({ success: false, code: "INVALID_CODE", error: "That code is not right." }).mockResolvedValueOnce({ success: false, code: "CODE_EXPIRED", error: "This code has expired." });
	fireEvent.change(screen.getByLabelText("Code"), { target: { value: "000000" } });
	press("Confirm email");
	expect(await screen.findByRole("alert")).toHaveTextContent("That code is not right.");
	expect(screen.getByLabelText("Code")).toHaveValue("");
	fireEvent.change(screen.getByLabelText("Code"), { target: { value: "111111" } });
	press("Confirm email");
	await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This code has expired."));
	expect(screen.getByRole("button", { name: "Send code" })).toBeEnabled();
	expect(onConfirmed).not.toHaveBeenCalled();
});

test("keeps the address when sending fails", async () => {
	sendCode.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ success: false, code: "RATE_LIMITED", error: "Please wait a few minutes." });
	await waitFor(() => expect(screen.getByPlaceholderText("you@example.com")).toHaveValue("me@example.com"));
	press("Send code");
	expect(await screen.findByRole("alert")).toHaveTextContent("We could not send a code. Please try again.");
	press("Send code");
	await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Please wait a few minutes."));
	expect(screen.getByPlaceholderText("you@example.com")).toHaveValue("me@example.com");
	press("Cancel");
	expect(onClose).toHaveBeenCalled();
});
