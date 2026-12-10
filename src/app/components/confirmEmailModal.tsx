"use client";

import { useEffect, useState } from "react";
import { Button, Input, InputOTP, Label, Modal, REGEXP_ONLY_DIGITS, TextField } from "@heroui/react";
import ControlledModal from "@components/controlledModal";
import { confirmEmailWithCode, getAccountEmailStatus, sendEmailConfirmationCode } from "@/app/actions/account-security";

/** Confirms the address of a login that only signs in with Twitch. The field starts with the address Twitch reported. */
export default function ConfirmEmailModal({ isOpen, onClose, onConfirmed, title = "Confirm your email", description = "Get account emails and sign in with a code." }: { isOpen: boolean; onClose: () => void; onConfirmed: (result: { signIn: boolean }) => void; title?: string; description?: string }) {
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [step, setStep] = useState<"email" | "code">("email");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!isOpen) return;
		let active = true;
		void getAccountEmailStatus()
			.then((status) => active && status.email && setEmail((current) => current || status.email!))
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, [isOpen]);

	function close() {
		if (pending) return;
		setStep("email");
		setCode("");
		setError(null);
		onClose();
	}

	async function send() {
		setPending(true);
		setError(null);
		try {
			const result = await sendEmailConfirmationCode(email);
			if (!result.success) setError(result.error);
			else setStep("code");
		} catch {
			setError("We could not send a code. Please try again.");
		} finally {
			setPending(false);
		}
	}

	async function confirm() {
		setPending(true);
		setError(null);
		try {
			const result = await confirmEmailWithCode(code);
			if (!result.success) {
				setError(result.error);
				if (result.code === "CODE_EXPIRED") {
					setStep("email");
					setCode("");
				}
				return;
			}
			setStep("email");
			setCode("");
			onConfirmed({ signIn: result.signIn });
		} catch {
			setError("We could not confirm your email. Please try again.");
		} finally {
			setPending(false);
		}
	}

	return (
		<ControlledModal variant='blur' isOpen={isOpen} showCloseButton={!pending} onClose={close}>
			<Modal.Header>
				<Modal.Heading>{title}</Modal.Heading>
				<p className='text-sm text-muted'>{step === "email" ? description : `Enter the code we sent to ${email.trim()}.`}</p>
			</Modal.Header>
			<Modal.Body className='space-y-3'>
				{step === "email" ? (
					<TextField type='email' value={email} onChange={setEmail} isRequired variant='secondary' isDisabled={pending}>
						<Label>Email address</Label>
						<Input placeholder='you@example.com' autoComplete='email' />
					</TextField>
				) : (
					<div className='space-y-2'>
						<Label>Code from your email</Label>
						<InputOTP aria-label='Code from your email' maxLength={6} value={code} onChange={setCode} pattern={REGEXP_ONLY_DIGITS} inputMode='numeric' autoComplete='one-time-code' variant='secondary' isDisabled={pending}>
							<InputOTP.Group>
								{Array.from({ length: 6 }, (_, index) => (
									<InputOTP.Slot key={index} index={index} />
								))}
							</InputOTP.Group>
						</InputOTP>
					</div>
				)}
				{error ? (
					<p role='alert' className='text-sm text-danger'>
						{error}
					</p>
				) : null}
			</Modal.Body>
			<Modal.Footer>
				<Button variant='tertiary' isDisabled={pending} onPress={step === "code" ? () => setStep("email") : close}>
					{step === "code" ? "Back" : "Cancel"}
				</Button>
				{step === "email" ? (
					<Button variant='primary' isPending={pending} isDisabled={pending || !email.trim()} onPress={() => void send()}>
						Send code
					</Button>
				) : (
					<Button variant='primary' isPending={pending} isDisabled={pending || code.length < 6} onPress={() => void confirm()}>
						Confirm email
					</Button>
				)}
			</Modal.Footer>
		</ControlledModal>
	);
}
