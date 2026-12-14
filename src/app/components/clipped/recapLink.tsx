"use client";
import { useState } from "react";
import { Button, Switch } from "@heroui/react";
import { IconCheck, IconLink, IconLock, IconWorld } from "@tabler/icons-react";

/** Whether anyone can open the recap, and the address it has then. */
export type RecapSharing = { isPublic: boolean; url: string; setPublic: (isPublic: boolean) => Promise<boolean> };

/** Says who can watch the recap, and changes it right there. */
export default function RecapLink({ sharing, className = "" }: { sharing: RecapSharing; className?: string }) {
	const { isPublic, url, setPublic } = sharing;
	const [saving, setSaving] = useState(false);
	const [copied, setCopied] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const Icon = isPublic ? IconWorld : IconLock;

	async function change(next: boolean) {
		setSaving(true);
		setProblem(null);
		const saved = await setPublic(next).catch(() => false);
		setSaving(false);
		if (!saved) setProblem(next ? "Your recap is still private. Try again." : "Your recap is still public. Try again.");
	}
	const copy = () =>
		navigator.clipboard.writeText(url).then(
			() => {
				setProblem(null);
				setCopied(true);
				setTimeout(() => setCopied(false), 2500);
			},
			() => setProblem("Your browser didn't allow copying. Select the link and copy it."),
		);

	return (
		<div className={`flex w-full flex-wrap items-center gap-x-6 gap-y-3 ${className}`}>
			<div className='flex min-w-0 flex-1 basis-64 items-center gap-3'>
				<Icon className={`size-6 shrink-0 ${isPublic ? "text-accent-soft-foreground" : "text-muted"}`} aria-hidden='true' />
				<div className='min-w-0'>
					<p className='font-semibold'>{isPublic ? "Anyone with the link can watch your recap" : "Only you can watch your recap"}</p>
					<p role={problem ? "alert" : undefined} className={`break-all text-sm ${problem ? "text-danger" : "text-muted"}`}>
						{problem ?? (isPublic ? url.replace("https://", "") : "Make it public to share it with a link.")}
					</p>
				</div>
			</div>
			<div className='flex items-center gap-4'>
				<Switch isSelected={isPublic} isDisabled={saving} onChange={(next) => void change(next)}>
					<Switch.Content>
						<Switch.Control>
							<Switch.Thumb />
						</Switch.Control>
						Public
					</Switch.Content>
				</Switch>
				<Button variant='secondary' isDisabled={!isPublic || saving} onPress={() => void copy()}>
					{copied ? <IconCheck className='size-4' /> : <IconLink className='size-4' />}
					{copied ? "Copied" : "Copy link"}
				</Button>
			</div>
		</div>
	);
}
