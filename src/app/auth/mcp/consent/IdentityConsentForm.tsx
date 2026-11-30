"use client";
import { useEffect, useState } from "react";
import { Alert, Avatar, Button, Card, Separator } from "@heroui/react";
import { IconShieldCheck } from "@tabler/icons-react";
import { AuthorizationLayout } from "./AuthorizationLayout";
import { CallbackHandoff } from "./CallbackHandoff";

type SignInResult = { error?: string; callbackUrl?: string; authorized?: boolean };
type Account = { name: string; email: string; image: string | null };

function returnable(url: string) {
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || (parsed.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname));
	} catch {
		return false;
	}
}

const returnToApp = (url: string) => window.location.assign(url);

export function IdentityConsentForm({ clientName, account, action, navigate = returnToApp }: { clientName: string; account: Account; action: (data: FormData) => Promise<SignInResult>; navigate?: (url: string) => void }) {
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string>();
	const [handoff, setHandoff] = useState<{ callbackUrl: string; authorized: boolean }>();
	useEffect(() => {
		// Return straight to the app; the handoff card stays as a fallback if navigation is blocked.
		if (handoff && returnable(handoff.callbackUrl)) navigate(handoff.callbackUrl);
	}, [handoff, navigate]);
	return (
		<AuthorizationLayout>
			{handoff ? (
				<CallbackHandoff clientName={clientName} {...handoff} />
			) : (
				<Card className='p-0'>
					<Card.Header className='gap-3 p-6 sm:p-8'>
						<h1 className='text-2xl font-semibold tracking-tight'>Sign in to {clientName}</h1>
						<Card.Description>{clientName} wants to use your Clipify account to sign you in. It will see your name, profile picture and email address.</Card.Description>
					</Card.Header>
					<form
						action={async (data) => {
							setPending(true);
							setError(undefined);
							try {
								const result = await action(data);
								if (result.error) setError(result.error);
								else if (result.callbackUrl) setHandoff({ callbackUrl: result.callbackUrl, authorized: result.authorized ?? data.get("accept") === "true" });
							} catch {
								setError("Clipify could not complete this sign-in. Try again.");
							} finally {
								setPending(false);
							}
						}}
					>
						<Card.Content className='flex flex-col gap-5 px-6 pb-6 sm:px-8'>
							<div className='flex items-center gap-3 rounded-xl border border-border p-4'>
								<Avatar size='sm' className='shrink-0'>
									<Avatar.Image src={account.image ?? undefined} alt='' />
									<Avatar.Fallback>{account.name.slice(0, 2).toUpperCase()}</Avatar.Fallback>
								</Avatar>
								<span className='min-w-0'>
									<span className='block truncate font-medium'>{account.name}</span>
									<span className='block truncate text-sm text-muted'>{account.email}</span>
								</span>
							</div>
							<p className='flex items-start gap-2 text-sm text-muted'>
								<IconShieldCheck size={18} className='shrink-0' aria-hidden='true' />
								{clientName} gets no access to your creators, overlays or clips.
							</p>
							{error && (
								<Alert status='danger' role='alert'>
									<Alert.Indicator />
									<Alert.Content>
										<Alert.Title>Sign-in could not be completed</Alert.Title>
										<Alert.Description>{error}</Alert.Description>
									</Alert.Content>
								</Alert>
							)}
						</Card.Content>
						<Separator />
						<Card.Footer className='flex flex-wrap justify-end gap-3 px-6 py-5 sm:px-8'>
							<Button type='submit' name='accept' value='false' variant='tertiary' isDisabled={pending}>
								Cancel
							</Button>
							<Button type='submit' name='accept' value='true' isPending={pending} isDisabled={pending}>
								Continue
							</Button>
						</Card.Footer>
					</form>
				</Card>
			)}
		</AuthorizationLayout>
	);
}
