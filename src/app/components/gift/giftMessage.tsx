"use client";

import { Description, Label, TextArea, TextField } from "@heroui/react";
import { GIFT_MESSAGE_LENGTH } from "@lib/gifts";

/** A few personal words for the friend. The sender writes them before the present is packed. */
export default function GiftMessage({ example, message, onChange }: { example: string; message: string; onChange: (message: string) => void }) {
	return (
		<TextField autoFocus fullWidth className='text-left'>
			<Label>Your message (optional)</Label>
			<TextArea variant='secondary' rows={4} maxLength={GIFT_MESSAGE_LENGTH} placeholder={example} value={message} onChange={(event) => onChange(event.target.value)} />
			<Description>Your friend sees it when they open the gift, and it can&apos;t be changed later. {GIFT_MESSAGE_LENGTH - message.length} characters left.</Description>
		</TextField>
	);
}

/** The sender's words once they can't be changed anymore. */
export function PackedMessage({ message }: { message: string }) {
	if (!message) return null;
	return (
		<figure className='flex w-full flex-col gap-1 rounded-2xl bg-surface-secondary p-4 text-left'>
			<figcaption className='text-sm text-muted'>Your message</figcaption>
			<blockquote className='whitespace-pre-line text-pretty wrap-anywhere'>{message}</blockquote>
		</figure>
	);
}
