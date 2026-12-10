type TwitchIdentity = { subject: string; email?: string; verified?: boolean; name?: string };
type Provider = { options?: { mapProfileToUser?: (profile: never) => unknown } };

/** Answers like Twitch does, passed through the profile mapping that the deployment has configured. */
export async function twitchUserInfo(provider: Provider, { subject, email, verified = true, name = "Fixture" }: TwitchIdentity) {
	const data = { sub: subject, preferred_username: name, email, email_verified: verified };
	const mapped = (await provider.options?.mapProfileToUser?.(data as never)) as Record<string, unknown> | undefined;
	return { user: { name, email, emailVerified: verified, ...mapped }, data };
}
