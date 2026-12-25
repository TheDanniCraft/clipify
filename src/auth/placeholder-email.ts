const PLACEHOLDER_DOMAIN = "@unconfirmed.invalid";

/**
 * Fills the required sign-in email of a login whose address nobody has proven yet.
 * It is never shown or mailed, and no one can receive a code for it.
 */
export function placeholderEmail(accountId: string, provider = "twitch") {
	return `${provider}-${accountId}${PLACEHOLDER_DOMAIN}`;
}

export function isPlaceholderEmail(email: string | null | undefined) {
	return Boolean(email?.toLowerCase().endsWith(PLACEHOLDER_DOMAIN));
}

/** The address a person may see for a login, if it has one. */
export function shownEmail(email: string | null | undefined) {
	return email && !isPlaceholderEmail(email) ? email : null;
}
