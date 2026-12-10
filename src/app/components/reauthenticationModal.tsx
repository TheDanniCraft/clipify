"use client";

import { useEffect, useState } from "react";
import { Button, InputOTP, Label, Modal, REGEXP_ONLY_DIGITS } from "@heroui/react";
import ControlledModal from "@components/controlledModal";
import { authClient } from "@/auth/client";
import { isPlaceholderEmail } from "@/auth/placeholder-email";

/** Asks for a fresh sign-in. Logins with a confirmed email can use a code instead of a provider. */
export default function ReauthenticationModal({ isOpen, onClose, callbackURL, errorCallbackURL, provider = "twitch" }: { isOpen: boolean; onClose: () => void; callbackURL: string; errorCallbackURL: string; provider?: "twitch" | "google" }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [email, setEmail] = useState<string | null>(null);
	const [codeSent, setCodeSent] = useState(false);
	const [code, setCode] = useState("");

	useEffect(() => {
		if (!isOpen) return;
		let active = true;
		void authClient
			.getSession()
			.then((result) => {
				const user = result.data?.user;
				if (active) setEmail(user?.emailVerified && !isPlaceholderEmail(user.email) ? user.email : null);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, [isOpen]);

	async function signIn() {
		setPending(true);
		setError(null);
		try {
			const result = await authClient.signIn.social({ provider, callbackURL, errorCallbackURL });
			if (result.error) throw new Error("SIGN_IN_NOT_STARTED");
		} catch {
			setError("Sign-in could not start. Please try again.");
		} finally {
			setPending(false);
		}
	}

	async function sendCode() {
		if (!email) return;
		setPending(true);
		setError(null);
		const result = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
		setPending(false);
		if (result.error) setError("We could not send a code. Please try again shortly.");
		else setCodeSent(true);
	}

	async function verifyCode() {
		if (!email) return;
		setPending(true);
		setError(null);
		const result = await authClient.signIn.emailOtp({ email, otp: code });
		if (result.error) {
			setPending(false);
			setError("That code could not be verified. Please check it or request a new code.");
			return;
		}
		window.location.assign(callbackURL);
	}

	return (
		<ControlledModal
			variant='blur'
			showCloseButton={!pending}
			isOpen={isOpen}
			onClose={() => {
				if (pending) return;
				setCodeSent(false);
				setCode("");
				onClose();
			}}
		>
			<Modal.Header>
				<Modal.Heading>Sign in again to continue</Modal.Heading>
			</Modal.Header>
			<Modal.Body className='space-y-3'>
				<p>{codeSent ? `Enter the code we sent to ${email}.` : "To verify it's you, please sign in again. Then you can return and finish this action."}</p>
				{codeSent ? (
					<div className='space-y-2'>
						<Label>Sign-in code</Label>
						<InputOTP aria-label='Sign-in code' maxLength={6} value={code} onChange={setCode} pattern={REGEXP_ONLY_DIGITS} inputMode='numeric' autoComplete='one-time-code' variant='secondary' isDisabled={pending}>
							<InputOTP.Group>
								{Array.from({ length: 6 }, (_, index) => (
									<InputOTP.Slot key={index} index={index} />
								))}
							</InputOTP.Group>
						</InputOTP>
					</div>
				) : null}
				{error && (
					<p role='alert' className='text-danger'>
						{error}
					</p>
				)}
			</Modal.Body>
			<Modal.Footer className='flex-wrap'>
				<Button variant='tertiary' onPress={onClose} isDisabled={pending}>
					Cancel
				</Button>
				{codeSent ? (
					<Button variant='primary' onPress={() => void verifyCode()} isPending={pending} isDisabled={pending || code.length < 6}>
						Sign in
					</Button>
				) : (
					<>
						{email ? (
							<Button variant='secondary' onPress={() => void sendCode()} isDisabled={pending}>
								Send code by email
							</Button>
						) : null}
						<Button variant='primary' onPress={() => void signIn()} isPending={pending}>
							Continue with {provider === "twitch" ? "Twitch" : "Google"}
						</Button>
					</>
				)}
			</Modal.Footer>
		</ControlledModal>
	);
}
