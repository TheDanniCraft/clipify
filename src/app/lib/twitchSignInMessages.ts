/** `stays` keeps a message on the page while the person follows its steps; the rest are toasts. */
export type TwitchMessage = { title: string; description: string; stays?: true };

const CODE_INSTEAD = "Try again, or use an email code.";

/** Someone proved this address with an email code, so this Twitch account no longer signs in with it on its own. */
export const EMAIL_IN_USE: TwitchMessage = { stays: true, title: "This email is already in use", description: "Sign in with your email, then connect Twitch in settings. Not your email? Change it on Twitch." };

/** Explains why Twitch sent a team member back, on the sign-in and invitation pages. */
export function teamSignInMessage(error: string | undefined, invitedEmail?: string): TwitchMessage | null {
	switch (error) {
		case undefined:
		case "":
			return null;
		case "account_not_linked":
			return EMAIL_IN_USE;
		case "invitation_email_mismatch":
			return { stays: true, title: "This Twitch account uses a different email", description: `The invitation was sent to ${invitedEmail}. Use the Twitch account with that email, or continue with an email code.` };
		case "email_not_verified":
			return { stays: true, title: "Use an email code for this invitation", description: "Twitch hasn't verified this email yet, so continue with an email code." };
		case "email_not_found":
			return { stays: true, title: "Add an email on Twitch", description: "Add an email address in your Twitch settings and try again, or use an email code." };
		case "access_denied":
			return { title: "Twitch sign-in was canceled", description: CODE_INSTEAD };
		default:
			return { title: "Twitch sign-in could not be completed", description: CODE_INSTEAD };
	}
}

/** Explains why Twitch could not be connected to the signed-in login. */
export function twitchConnectionMessage(error: string): TwitchMessage {
	switch (error) {
		case "account_already_linked_to_different_user":
			return { stays: true, title: "This Twitch account can't be connected", description: "It already has its own email on Clipify. Sign in with that email instead." };
		case "reauthentication_required":
			return { stays: true, title: "Sign in again to connect Twitch", description: "Sign in with an email code again, then connect Twitch." };
		case "twitch_already_connected":
			return { title: "Twitch is already connected", description: "This login already uses another Twitch account. Nothing was changed." };
		case "access_denied":
			return { title: "Twitch was not connected", description: "You canceled on Twitch. You can connect whenever you are ready." };
		default:
			return { title: "Twitch could not be connected", description: "Nothing was changed. Please try again." };
	}
}

/** Explains why the account email was not taken over from Twitch. */
export function emailRefreshMessage(error: string): TwitchMessage {
	const title = "Your email was not changed";
	switch (error) {
		case "email_unchanged":
			return { title: "Your email is up to date", description: "Your Clipify email already matches Twitch." };
		case "email_not_verified":
		case "email_not_found":
			return { stays: true, title: "Verify your email on Twitch", description: "Verify your email address in your Twitch settings, then refresh again. Your Clipify email was not changed." };
		case "email_in_use":
			return { stays: true, title, description: "Another Clipify login already uses the email of your Twitch account. Use “Change email” to choose a different address." };
		case "twitch_account_mismatch":
			return { stays: true, title, description: "You signed in with a different Twitch account. Switch to the one connected to this login, then refresh again." };
		case "email_refresh_expired":
			return { title, description: "The confirmation expired. Please start again." };
		case "access_denied":
			return { title, description: "You canceled on Twitch." };
		default:
			return { title, description: "Twitch sign-in could not be completed. Please try again." };
	}
}

export function maskedEmail(email: string) {
	const [local, domain] = email.split("@");
	return `${local.slice(0, 2)}${"•".repeat(Math.max(2, local.length - 2))}@${domain}`;
}
