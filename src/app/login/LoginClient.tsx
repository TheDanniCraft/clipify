"use client";

import { trackEvent } from "@lib/analytics";
import { useState } from "react";
import { Button, Link } from "@components/heroui-client";
import { IconBrandTwitch } from "@tabler/icons-react";
import { authClient } from "@/auth/client";
import { oauthLoginPath, resumeOAuthLogin, saveOAuthLoginRetry } from "@/auth/oauth-login-retry";

export default function LoginClient({ returnUrl, oauthAuthorization = false }: { returnUrl: string; oauthAuthorization?: boolean }) {
	const [pending, setPending] = useState(false);
	const [localError, setLocalError] = useState<string | null>(null);
	const [retryUnavailable, setRetryUnavailable] = useState(false);

	function showExpired() {
		setRetryUnavailable(true);
		setLocalError("This sign-in request expired. Return to the app and start sign-in again.");
		setPending(false);
	}

	function openTeamSignIn(event: React.MouseEvent) {
		if (!oauthAuthorization) return;
		event.preventDefault();
		if (!resumeOAuthLogin()) return showExpired();
		window.location.assign(oauthLoginPath("/login/editor"));
	}

	async function signInWithTwitch() {
		setPending(true);
		setLocalError(null);
		trackEvent("auth_started", { provider: "twitch", source: oauthAuthorization ? "oauth_authorization" : returnUrl === "/checkout/continue" ? "checkout" : "login" });
		try {
			if (oauthAuthorization && !resumeOAuthLogin()) {
				showExpired();
				return;
			}
			const result = await authClient.signIn.social({
				provider: "twitch",
				// The login page forwards a signed-in person to the home of their workspace.
				callbackURL: oauthAuthorization ? "/dashboard" : !returnUrl || returnUrl === "/dashboard" ? "/login" : returnUrl,
				// The provider client already carries the signed request in OAuth state.
				errorCallbackURL: oauthAuthorization ? saveOAuthLoginRetry(window.sessionStorage, `${window.location.pathname}${window.location.search}`) : returnUrl ? `/login?returnUrl=${encodeURIComponent(returnUrl)}` : "/login",
			});
			if (result.error) {
				trackEvent("auth_failed", { provider: "twitch", reason: "start_rejected" });
				setLocalError("Twitch sign-in could not be started. Please try again.");
				setPending(false);
			}
		} catch {
			trackEvent("auth_failed", { provider: "twitch", reason: "network" });
			setLocalError("Twitch sign-in could not be started. Please try again.");
			setPending(false);
		}
	}

	return (
		<div className='flex flex-col items-center gap-3'>
			<Button aria-label='Login with Twitch' isDisabled={pending || retryUnavailable} isPending={pending} onPress={signInWithTwitch} fullWidth size='lg' variant='primary'>
				<IconBrandTwitch aria-hidden='true' />
				{pending ? "Connecting to Twitch…" : "Login with Twitch"}
			</Button>
			{localError ? (
				<p className='max-w-sm text-center text-sm text-danger' role='alert'>
					{localError}
				</p>
			) : null}
			<Link href={returnUrl ? `/login/editor?returnUrl=${encodeURIComponent(returnUrl)}` : "/login/editor"} onClick={openTeamSignIn} className='text-sm text-muted'>
				Team member? Sign in here
			</Link>
		</div>
	);
}
