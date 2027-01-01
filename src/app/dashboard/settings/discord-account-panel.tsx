"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Chip } from "@heroui/react";
import { IconBrandDiscord } from "@tabler/icons-react";
import ConfirmModal from "@components/confirmModal";
import { notify as addToast } from "@lib/toast";
import { connectDiscordAccount, disconnectDiscordAccount, readDiscordAccount } from "@/app/actions/discord-account";

/** Reads the result Discord sent back once, so a reload does not show it again. */
function takeResult() {
	const search = new URLSearchParams(window.location.search);
	const outcome = search.get("discord");
	const error = search.get("error");
	if (!outcome) return null;
	for (const key of ["discord", "error", "error_description"]) search.delete(key);
	window.history.replaceState(null, "", `${window.location.pathname}${search.size ? `?${search.toString()}` : ""}${window.location.hash}`);
	return { linked: outcome === "linked", error };
}

const failures: Record<string, string> = {
	access_denied: "You cancelled the request in Discord.",
	account_already_linked_to_different_user: "This Discord account is linked to another Clipify login. Disconnect it there first.",
};

export default function DiscordAccountPanel() {
	const [linked, setLinked] = useState<boolean | null>(null);
	const [loadError, setLoadError] = useState(false);
	const [pending, setPending] = useState(false);
	const [confirming, setConfirming] = useState(false);

	const load = useCallback(async () => {
		try {
			const account = await readDiscordAccount();
			setLinked(account.available ? account.linked : null);
			setLoadError(false);
		} catch {
			setLoadError(true);
		}
	}, []);

	useEffect(() => {
		const result = takeResult();
		if (result?.linked) addToast({ title: "Discord linked", description: "Type /help in Discord to see what you can do.", color: "success" });
		else if (result) addToast({ title: "Discord could not be linked", description: (result.error && Object.hasOwn(failures, result.error) && failures[result.error]) || "Please try again.", color: "danger" });
		queueMicrotask(() => void load());
	}, [load]);

	async function retry() {
		setPending(true);
		await load();
		setPending(false);
	}

	async function connect() {
		setPending(true);
		const result = await connectDiscordAccount().catch(() => ({ success: false as const, error: "Please try again." }));
		if (result.success) return window.location.assign(result.url);
		setPending(false);
		addToast({ title: "Discord could not be linked", description: result.error, color: "danger" });
	}

	async function disconnect() {
		setPending(true);
		const result = await disconnectDiscordAccount().catch(() => ({ success: false, error: "Please try again." }));
		setPending(false);
		if (!result.success) {
			addToast({ title: "Discord could not be disconnected", description: result.error, color: "danger" });
			return;
		}
		setConfirming(false);
		setLinked(false);
		addToast({ title: "Discord disconnected", color: "success" });
	}

	if (linked === null && !loadError) return null;
	return (
		<>
			<Card className='w-full' role='region' aria-labelledby='discord-account-title'>
				<Card.Header>
					<Card.Title id='discord-account-title'>Clipify in Discord</Card.Title>
					<Card.Description>Control your overlay, save clips to playlists and approve posts with the Clipify bot.</Card.Description>
				</Card.Header>
				<Card.Content className='p-0'>
					<div className='flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between'>
						<div className='flex min-w-0 items-center gap-3'>
							<span className='flex size-10 shrink-0 items-center justify-center rounded-full bg-default'>
								<IconBrandDiscord size={21} aria-hidden='true' />
							</span>
							<div className='min-w-0'>
								<p className='font-semibold'>Discord</p>
								<p className='text-sm text-muted'>{loadError ? "Your connection could not be loaded" : linked ? "Uses your Clipify permissions" : "Link your account to use the bot for your channel"}</p>
							</div>
							{linked && (
								<Chip color='success' variant='soft' size='sm'>
									Connected
								</Chip>
							)}
						</div>
						<Button className='w-full sm:w-auto' size='sm' variant={loadError ? "secondary" : linked ? "danger-soft" : "primary"} isPending={pending && !confirming} onPress={() => (loadError ? void retry() : linked ? setConfirming(true) : void connect())}>
							{loadError ? "Try again" : linked ? "Disconnect" : "Connect"}
						</Button>
					</div>
				</Card.Content>
			</Card>
			<ConfirmModal isOpen={confirming} isPending={pending} onOpenChange={setConfirming} title='Disconnect Discord?' confirmLabel='Disconnect' description='The bot can no longer manage your channel. Servers connected for Automations stay connected.' onConfirm={disconnect} />
		</>
	);
}
