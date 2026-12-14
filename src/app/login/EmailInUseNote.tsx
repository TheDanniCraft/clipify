"use client";

import { Alert, Link } from "@heroui/react";
import { EMAIL_IN_USE } from "@lib/twitchSignInMessages";

/** Shown when this Twitch account's email belongs to a login that signs in by email. */
export default function EmailInUseNote({ href }: { href: string }) {
	return (
		<Alert status='warning' role='alert' className='mt-8 text-left'>
			<Alert.Indicator />
			<Alert.Content>
				<Alert.Title>{EMAIL_IN_USE.title}</Alert.Title>
				<Alert.Description>{EMAIL_IN_USE.description}</Alert.Description>
				<Link href={href} className='mt-2 text-sm font-medium underline'>
					Sign in with email
				</Link>
			</Alert.Content>
		</Alert>
	);
}
