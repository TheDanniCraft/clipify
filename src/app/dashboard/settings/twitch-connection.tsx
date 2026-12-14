"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Chip, Modal } from "@heroui/react";
import ControlledModal from "@components/controlledModal";
import ReauthenticationModal from "@components/reauthenticationModal";
import { TwitchNotice } from "@components/teamTwitchSignIn";
import { notify as addToast } from "@lib/toast";
import { twitchConnectionMessage } from "@lib/twitchSignInMessages";
import { authClient } from "@/auth/client";
import { listLinkedAccounts } from "@/app/actions/account-security";

const SECURITY_PAGE = "/dashboard/settings/security";

/** `onPrimaryAccount` reports that this login has the Twitch account its creator profile belongs to. */
export default function TwitchConnection({ onPrimaryAccount }: { onPrimaryAccount?: () => void }) {
	const [state, setState] = useState<"loading" | "failed" | "connected" | "available">("loading");
	const [confirming, setConfirming] = useState(false);
	const [pending, setPending] = useState(false);
	const [startFailed, setStartFailed] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [reauthenticating, setReauthenticating] = useState(false);

	const load = useCallback(async () => {
		try {
			const result = await listLinkedAccounts();
			if (result.data?.some((account) => account.isPrimary)) onPrimaryAccount?.();
			setState(!result.data ? "failed" : result.data.some((account) => account.providerId === "twitch") ? "connected" : "available");
		} catch {
			setState("failed");
		}
	}, [onPrimaryAccount]);

	useEffect(() => {
		queueMicrotask(() => void load());
	}, [load]);

	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const outcome = params.get("twitch");
		if (outcome === "reauthenticated") {
			params.delete("twitch");
			window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`);
			queueMicrotask(() => setConfirming(true));
			return;
		}
		if (outcome !== "connected" && outcome !== "failed") return;
		const error = params.get("error") ?? "";
		for (const key of ["twitch", "error", "error_description"]) params.delete(key);
		window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`);
		if (outcome === "connected") addToast({ title: "Twitch connected", description: "You can now sign in with Twitch.", color: "success" });
		else if (error === "reauthentication_required") queueMicrotask(() => setReauthenticating(true));
		else queueMicrotask(() => setFailure(error));
	}, []);

	async function connect() {
		setPending(true);
		setStartFailed(false);
		try {
			// Twitch asks again, so the person sees which account they are about to connect.
			const result = await authClient.linkSocial({ provider: "twitch", callbackURL: `${SECURITY_PAGE}?twitch=connected`, errorCallbackURL: `${SECURITY_PAGE}?twitch=failed`, additionalParams: { force_verify: "true" } });
			if (result.error) throw new Error("CONNECTION_NOT_STARTED");
		} catch {
			setStartFailed(true);
			setPending(false);
		}
	}

	return (
		<>
			<div className='flex flex-col gap-3 p-5'>
				<div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
					<div>
						<p className='text-sm font-semibold'>Twitch sign-in</p>
						<p className='text-sm text-muted'>{state === "loading" ? "Checking your Twitch connection…" : state === "failed" ? "Your Twitch connection could not be loaded." : state === "connected" ? "You can sign in with Twitch." : "Connect Twitch to sign in without an email code."}</p>
					</div>
					{state === "available" ? (
						<Button variant='secondary' onPress={() => setConfirming(true)}>
							Connect Twitch
						</Button>
					) : state === "connected" ? (
						<Chip color='success' size='sm' variant='soft'>
							Connected
						</Chip>
					) : state === "failed" ? (
						<Button
							variant='secondary'
							onPress={() => {
								setState("loading");
								void load();
							}}
						>
							Try again
						</Button>
					) : null}
				</div>
				{failure !== null ? <TwitchNotice {...twitchConnectionMessage(failure)} /> : null}
			</div>
			<ControlledModal variant='blur' isOpen={confirming} showCloseButton={!pending} onClose={() => !pending && setConfirming(false)}>
				<Modal.Header>
					<Modal.Heading>Connect Twitch?</Modal.Heading>
				</Modal.Header>
				<Modal.Body className='space-y-3'>
					<p>You can then sign in with Twitch. You also get your own creator account:</p>
					<ul className='list-disc space-y-1 pl-5'>
						<li>Your Pro trial starts right away.</li>
						<li>You get a public creator page with your Twitch name.</li>
						<li>Product emails are switched on. You can unsubscribe anytime.</li>
					</ul>
					<p>Already use Clipify with this Twitch account? Your channel and settings come with you.</p>
					<p className='font-medium'>This Twitch account can&apos;t be disconnected afterwards.</p>
					{startFailed ? (
						<p role='alert' className='text-sm text-danger'>
							Twitch could not be opened. Please try again.
						</p>
					) : null}
				</Modal.Body>
				<Modal.Footer>
					<Button variant='tertiary' isDisabled={pending} onPress={() => setConfirming(false)}>
						Cancel
					</Button>
					<Button variant='primary' isPending={pending} isDisabled={pending} onPress={() => void connect()}>
						Connect Twitch
					</Button>
				</Modal.Footer>
			</ControlledModal>
			{/* Connecting can join two logins, so it needs a recent sign-in. */}
			<ReauthenticationModal
				isOpen={reauthenticating}
				onClose={() => {
					setReauthenticating(false);
					setFailure("reauthentication_required");
				}}
				callbackURL={`${SECURITY_PAGE}?twitch=reauthenticated`}
				errorCallbackURL={`${SECURITY_PAGE}?twitch=failed`}
			/>
		</>
	);
}
