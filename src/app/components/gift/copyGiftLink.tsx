"use client";

import { useState } from "react";
import { Button, Input, TextField } from "@heroui/react";
import { IconCheck, IconCopy } from "@tabler/icons-react";

export function useCopy() {
	const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			setCopied("yes");
			setTimeout(() => setCopied(null), 2500);
		} catch {
			setCopied("failed");
		}
	}
	return { copied, copy };
}

export default function CopyGiftLink({ url, autoFocus = false }: { url: string; autoFocus?: boolean }) {
	const { copied, copy } = useCopy();
	return (
		<div className='flex w-full flex-col gap-3'>
			<TextField aria-label='Gift link' value={url} isReadOnly>
				<Input variant='secondary' className='text-center font-medium max-sm:px-2 max-sm:text-xs' onFocus={(event) => event.currentTarget.select()} />
			</TextField>
			<Button autoFocus={autoFocus} fullWidth size='lg' onPress={() => void copy(url)}>
				{copied === "yes" ? <IconCheck aria-hidden='true' className='size-5' /> : <IconCopy aria-hidden='true' className='size-5' />}
				{copied === "yes" ? "Copied" : "Copy gift link"}
			</Button>
			<p role='status' className='sr-only'>
				{copied === "yes" ? "Gift link copied" : null}
			</p>
			{copied === "failed" ? (
				<p role='alert' className='text-sm text-danger'>
					Your browser didn&apos;t allow copying. Select the link above and copy it.
				</p>
			) : null}
		</div>
	);
}
