import { useEffect } from "react";
import { Alert, Button, Link, Separator } from "@heroui/react";
import { IconBrandTwitch } from "@tabler/icons-react";
import { legalDocumentRoutes } from "@lib/legal/documents";
import { notify as addToast } from "@lib/toast";
import type { TwitchMessage } from "@lib/twitchSignInMessages";

/** Twitch as the second way in for team members, below the email code. */
export function TeamTwitchOption({ isPending, isDisabled, onPress }: { isPending: boolean; isDisabled: boolean; onPress: () => void }) {
	return (
		<div className='flex w-full flex-col gap-4'>
			<div className='flex items-center gap-3 text-xs text-muted'>
				<Separator className='flex-1' />
				or
				<Separator className='flex-1' />
			</div>
			<Button type='button' variant='outline' fullWidth isPending={isPending} isDisabled={isDisabled} onPress={onPress}>
				<IconBrandTwitch aria-hidden='true' size={18} />
				Continue with Twitch
			</Button>
			<p className='text-center text-xs leading-relaxed text-muted'>
				New to Clipify? Twitch also sets up your own creator account with product emails on. By continuing, you agree to our{" "}
				<Link href={legalDocumentRoutes.terms} className='text-xs underline'>
					Terms
				</Link>{" "}
				and{" "}
				<Link href={legalDocumentRoutes.privacy} className='text-xs underline'>
					Privacy Policy
				</Link>
				.
			</p>
		</div>
	);
}

/** Explains what happened at Twitch. Only messages with steps to follow stay on the page. */
export function TwitchNotice({ title, description, stays }: TwitchMessage) {
	useEffect(() => {
		if (!stays) addToast({ title, description, color: "warning" });
	}, [title, description, stays]);
	if (!stays) return null;
	return (
		<Alert status='warning' role='alert' className='text-left'>
			<Alert.Indicator />
			<Alert.Content>
				<Alert.Title>{title}</Alert.Title>
				<Alert.Description>{description}</Alert.Description>
			</Alert.Content>
		</Alert>
	);
}
