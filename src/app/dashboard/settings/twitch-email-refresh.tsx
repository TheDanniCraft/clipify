"use client";

import { useEffect, useState } from "react";
import { Button, InputOTP, Label, Modal, REGEXP_ONLY_DIGITS } from "@heroui/react";
import ControlledModal from "@components/controlledModal";
import { TwitchNotice } from "@components/teamTwitchSignIn";
import { notify as addToast } from "@lib/toast";
import { emailRefreshMessage } from "@lib/twitchSignInMessages";
import { authClient } from "@/auth/client";
import { confirmTwitchEmailRefresh, requestCurrentEmailChangeCode } from "@/app/actions/account-security";

const SECURITY_PAGE = "/dashboard/settings/security";

/** Reports how the last refresh ended after Twitch sent the person back. */
export function TwitchEmailRefreshResult() {
	const [failure, setFailure] = useState<string | null>(null);
	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const outcome = params.get("twitchEmail");
		if (outcome !== "updated" && outcome !== "failed") return;
		const error = params.get("error") ?? "";
		for (const key of ["twitchEmail", "error", "error_description"]) params.delete(key);
		window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`);
		if (outcome === "updated") addToast({ title: "Email updated", description: "Your Clipify email now matches Twitch.", color: "success" });
		else queueMicrotask(() => setFailure(error));
	}, []);
	return failure !== null ? <TwitchNotice {...emailRefreshMessage(failure)} /> : null;
}

export default function TwitchEmailRefresh({ currentEmail }: { currentEmail: string }) {
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState<"send" | "confirm" | "twitch">("send");
	const [code, setCode] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	function close() {
		if (pending) return;
		setOpen(false);
		setStep("send");
		setCode("");
		setError(null);
	}

	async function run(action: () => Promise<string | null>, failed: string) {
		setPending(true);
		setError(null);
		try {
			setError(await action());
		} catch {
			setError(failed);
		}
		setPending(false);
	}

	const sendCode = () =>
		run(async () => {
			await requestCurrentEmailChangeCode();
			setStep("confirm");
			return null;
		}, "The code could not be sent. Please try again in a moment.");

	const continueToTwitch = () =>
		run(async () => {
			if (step === "confirm") {
				if (!(await confirmTwitchEmailRefresh(code)).success) {
					setCode("");
					return "That code did not work. Check it or start again.";
				}
				// The code is used up now, so another attempt goes straight to Twitch.
				setStep("twitch");
			}
			const result = await authClient.linkSocial({ provider: "twitch", callbackURL: `${SECURITY_PAGE}?twitchEmail=updated`, errorCallbackURL: `${SECURITY_PAGE}?twitchEmail=failed`, additionalData: { emailRefresh: true }, additionalParams: { force_verify: "true" } });
			return result.error ? "Twitch could not be opened. Please try again." : null;
		}, "Twitch could not be opened. Please try again.");

	return (
		<>
			<Button variant='secondary' onPress={() => setOpen(true)}>
				Refresh from Twitch
			</Button>
			<ControlledModal variant='blur' isOpen={open} showCloseButton={!pending} onClose={close}>
				<Modal.Header>
					<Modal.Heading>Use your Twitch email?</Modal.Heading>
				</Modal.Header>
				<Modal.Body className='space-y-4'>
					{step === "send" ? <p>Your Clipify email changes to the one on your Twitch account. First, we send a code to {currentEmail}.</p> : null}
					{step === "confirm" ? (
						<div className='space-y-2'>
							<Label>Code from your current email</Label>
							<InputOTP aria-label='Code from your current email' maxLength={6} value={code} onChange={setCode} pattern={REGEXP_ONLY_DIGITS} inputMode='numeric' autoComplete='one-time-code' variant='secondary' isDisabled={pending}>
								<InputOTP.Group>
									{Array.from({ length: 6 }, (_, index) => (
										<InputOTP.Slot key={index} index={index} />
									))}
								</InputOTP.Group>
							</InputOTP>
						</div>
					) : null}
					{step === "twitch" ? <p>Your current email is confirmed. Continue to Twitch to finish.</p> : null}
					{error ? (
						<p role='alert' className='text-sm text-danger'>
							{error}
						</p>
					) : null}
				</Modal.Body>
				<Modal.Footer>
					<Button variant='tertiary' isDisabled={pending} onPress={close}>
						Cancel
					</Button>
					{step === "send" ? (
						<Button variant='primary' isPending={pending} isDisabled={pending} onPress={() => void sendCode()}>
							Send code
						</Button>
					) : (
						<Button variant='primary' isPending={pending} isDisabled={pending || (step === "confirm" && code.length !== 6)} onPress={() => void continueToTwitch()}>
							Continue to Twitch
						</Button>
					)}
				</Modal.Footer>
			</ControlledModal>
		</>
	);
}
