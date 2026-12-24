"use client";

import { useRef, useState } from "react";
import { Button, Description, Label, TextArea, TextField } from "@heroui/react";
import { saveGiftMessage } from "@actions/gifts";
import { GIFT_MESSAGE_LENGTH } from "@lib/gifts";
import { giftTheme, type GiftTheme } from "@lib/giftThemes";

/** A few personal words for the friend. They are saved as soon as the sender leaves the field. */
export default function GiftMessage({ url, theme, message, onChange }: { url: string; theme: GiftTheme; message: string; onChange: (message: string) => void }) {
	const saved = useRef(message);
	const [status, setStatus] = useState<"idle" | "pending" | "saved" | "failed">("idle");

	async function save() {
		if (message === saved.current) return;
		setStatus("pending");
		const isSaved = await saveGiftMessage(url.split("/").pop() ?? "", message).catch(() => false);
		if (isSaved) saved.current = message;
		setStatus(isSaved ? "saved" : "failed");
	}

	return (
		<div className='flex w-full flex-col gap-2 text-left'>
			<TextField fullWidth>
				<Label>Your message (optional)</Label>
				<TextArea
					variant='secondary'
					rows={2}
					maxLength={GIFT_MESSAGE_LENGTH}
					placeholder={giftTheme(theme).words.example}
					value={message}
					onChange={(event) => {
						onChange(event.target.value);
						setStatus("idle");
					}}
					onBlur={() => void save()}
				/>
				<Description>{status === "saved" ? "Saved. Your friend sees it when they open the gift." : status === "pending" ? "Saving your message" : `Your friend sees it when they open the gift. ${GIFT_MESSAGE_LENGTH - message.length} characters left.`}</Description>
			</TextField>
			{status === "failed" ? (
				<div role='alert' className='flex items-center justify-between gap-3 text-sm text-danger'>
					Your message wasn&apos;t saved.
					<Button size='sm' variant='secondary' onPress={() => void save()}>
						Try again
					</Button>
				</div>
			) : null}
		</div>
	);
}
