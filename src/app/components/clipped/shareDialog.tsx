"use client";
import { useState, type ComponentType } from "react";
import { Button, Modal, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { IconBrandDiscord, IconBrandInstagram, IconBrandThreads, IconBrandX, IconCheck, IconCopy, IconDownload } from "@tabler/icons-react";
import { useRecapFormat } from "./format";
import RecapLink, { type RecapSharing } from "./recapLink";
import { SharePicture, type SharePictureProps } from "./shareCard";
import { createShareFile, saveShareFile } from "./shareFile";
import { RECAP_LINK, type ShareShape } from "./shareImage";

type Place = "discord" | "instagram" | "x" | "threads";
type PlaceDetails = { label: string; icon: ComponentType<{ className?: string }>; shape: ShareShape; action: string; done: string; hint: string };
/** Where a new post opens with its text already filled in. */
const composers: Partial<Record<Place, string>> = { x: "https://x.com/intent/post", threads: "https://www.threads.com/intent/post" };
const places: Record<Place, PlaceDetails> = {
	discord: { label: "Discord", icon: IconBrandDiscord, shape: "wide", action: "Copy image", done: "Copied", hint: "Paste it into any Discord channel." },
	instagram: { label: "Instagram", icon: IconBrandInstagram, shape: "square", action: "Save square image", done: "Saved", hint: "Square, so nothing gets cropped in your feed." },
	x: { label: "X", icon: IconBrandX, shape: "wide", action: "Copy image and open X", done: "Copied", hint: "Paste the image into the post that opens." },
	threads: { label: "Threads", icon: IconBrandThreads, shape: "wide", action: "Copy image and open Threads", done: "Copied", hint: "Paste the image into the post that opens." },
};

export default function ShareDialog({ sharing, isOpen, onOpenChange, ...picture }: SharePictureProps & { sharing: RecapSharing; isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
	const { recap, images } = picture;
	const format = useRecapFormat();
	const [place, setPlace] = useState<Place>("discord");
	const [isDone, setIsDone] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const copies = place !== "instagram";
	const { shape, action, done: doneLabel, hint } = places[place];

	async function shareImage() {
		setProblem(null);
		try {
			if (copies) await navigator.clipboard.write([new ClipboardItem({ "image/png": createShareFile({ ...picture, shape, format }) })]);
			else await saveShareFile({ ...picture, shape, format });
			setIsDone(true);
			setTimeout(() => setIsDone(false), 2500);
			const text = `My ${recap.year} in Twitch clips. ${sharing.isPublic ? `Watch it: ${sharing.url}` : `Get your own: https://${RECAP_LINK}`}`;
			if (composers[place]) window.open(`${composers[place]}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
		} catch {
			setProblem(copies ? "Your browser didn't allow copying. Close this window and choose Download." : "The image couldn't be created. Try another layout.");
		}
	}
	return (
		<Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
			<Modal.Container size='lg' scroll='inside'>
				<Modal.Dialog aria-label='Share your recap'>
					<Modal.CloseTrigger aria-label='Close sharing' />
					<Modal.Header>
						<Modal.Heading>Share your {recap.year}</Modal.Heading>
					</Modal.Header>
					<Modal.Body>
						<div className='flex flex-col gap-5 pt-2'>
							<div className='aspect-video w-full'>
								<SharePicture {...picture} shape={shape} className='max-h-full rounded-lg' />
							</div>
							<ToggleButtonGroup aria-label='Where to share' fullWidth selectionMode='single' disallowEmptySelection selectedKeys={new Set([place])} onSelectionChange={(keys) => setPlace([...keys][0] as Place)}>
								{(Object.keys(places) as Place[]).map((id, index) => {
									const { label, icon: Icon } = places[id];
									return (
										<ToggleButton key={id} id={id} aria-label={label}>
											{index ? <ToggleButtonGroup.Separator /> : null}
											<Icon className='size-5' />
											<span className='max-sm:hidden'>{label}</span>
										</ToggleButton>
									);
								})}
							</ToggleButtonGroup>
							<div className='space-y-2'>
								<Button fullWidth size='lg' isDisabled={!images} onPress={() => void shareImage()}>
									{isDone ? <IconCheck className='size-5' /> : copies ? <IconCopy className='size-5' /> : <IconDownload className='size-5' />}
									{isDone ? doneLabel : action}
								</Button>
								<p className='text-center text-sm text-muted'>{hint}</p>
							</div>
							{problem ? (
								<p role='alert' className='text-danger'>
									{problem}
								</p>
							) : null}
							<RecapLink sharing={sharing} className='border-t border-separator pt-5' />
						</div>
					</Modal.Body>
				</Modal.Dialog>
			</Modal.Container>
		</Modal.Backdrop>
	);
}
