"use client";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Checkbox, Description, Input, Label, Link, ListBox, Modal, Select, Spinner, Switch, TextArea, TextField } from "@heroui/react";
import { IconPlayerPlay } from "@tabler/icons-react";
import { approveAutopostPostAction, listAutopostDiscordChannelsAction, readTikTokApprovalInfoAction } from "@actions/automations";
import { autopostTextLimits, type AutopostProvider, type DiscordRole } from "@lib/autopost";
import { trackProductEvent } from "@lib/analytics";
import { notify } from "@lib/toast";
import ControlledModal from "@components/controlledModal";
import DiscordCaptionField from "./discordCaptionField";

export type ApprovalPost = { id: string; provider: AutopostProvider; clipTitle: string; clipThumbnailUrl: string | null; title: string; caption: string; destination: string | null; connectionId: string | null };
type TikTokInfo = Extract<Awaited<ReturnType<typeof readTikTokApprovalInfoAction>>, { success: true }>["info"];
const privacyLabels: Record<string, string> = { PUBLIC_TO_EVERYONE: "Everyone", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", SELF_ONLY: "Only me" };

function Toggle({ label, isSelected, isDisabled, onChange }: { label: string; isSelected: boolean; isDisabled?: boolean; onChange: (value: boolean) => void }) {
	return (
		<Switch isSelected={isSelected} isDisabled={isDisabled} onChange={onChange}>
			<Switch.Content>
				<Switch.Control>
					<Switch.Thumb />
				</Switch.Control>
				<Label>{label}</Label>
			</Switch.Content>
		</Switch>
	);
}

/** Plays the finished video. TikTok wants it to be seen before posting, so there it loads on its own. */
function PostVideo({ ownerId, post, autoLoad }: { ownerId: string; post: ApprovalPost; autoLoad: boolean }) {
	const [run, setRun] = useState(autoLoad ? 1 : 0);
	const [video, setVideo] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		if (!run) return;
		const abort = new AbortController();
		let url: string | null = null;
		void fetch(`/api/automations/preview?${new URLSearchParams({ ownerId, id: post.id })}`, { signal: abort.signal })
			.then(async (response) => {
				if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error);
				url = URL.createObjectURL(await response.blob());
				if (abort.signal.aborted) URL.revokeObjectURL(url);
				else setVideo(url);
			})
			.catch((cause: unknown) => {
				if (!abort.signal.aborted) setError((cause instanceof Error && !(cause instanceof TypeError) && cause.message) || "The video preview could not be created.");
			});
		return () => {
			abort.abort();
			if (url) URL.revokeObjectURL(url);
		};
	}, [ownerId, post.id, run]);

	if (video) return <video src={video} controls playsInline aria-label={`Video of ${post.clipTitle}`} className='mx-auto max-h-96 w-auto max-w-full rounded-lg bg-black' />;
	const loading = run > 0 && !error;
	return (
		<div className='space-y-2'>
			{post.clipThumbnailUrl ? <img src={post.clipThumbnailUrl} alt={`Preview of ${post.clipTitle}`} className='aspect-video w-full rounded-lg object-cover' /> : null}
			{error ? (
				<p className='text-sm text-danger' role='alert'>
					{error}
				</p>
			) : null}
			{loading ? (
				<p className='flex items-center gap-2 text-sm text-muted' role='status'>
					<Spinner size='sm' aria-hidden /> Preparing the video. This can take up to a minute.
				</p>
			) : (
				<Button
					size='sm'
					variant='secondary'
					onPress={() => {
						setError(null);
						setRun((value) => value + 1);
					}}
				>
					<IconPlayerPlay className='size-4' aria-hidden />
					{error ? "Try again" : "Watch the video"}
				</Button>
			)}
		</div>
	);
}

/** TikTok's guidelines: preview, editable caption, no preset visibility, explicit consent before posting. */
export default function AutopostApprovalModal({ ownerId, post, onClose, onDone }: { ownerId: string; post: ApprovalPost; onClose: () => void; onDone: () => void }) {
	const tiktok = post.provider === "tiktok";
	const limit = autopostTextLimits[post.provider];
	const [title, setTitle] = useState(post.title);
	const [caption, setCaption] = useState(post.caption);
	const [roles, setRoles] = useState<DiscordRole[]>([]);
	const [info, setInfo] = useState<TikTokInfo | null>(null);
	const [infoError, setInfoError] = useState<string | null>(null);
	const [privacy, setPrivacy] = useState<string | null>(null);
	const [allowComments, setAllowComments] = useState(false);
	const [allowDuet, setAllowDuet] = useState(false);
	const [allowStitch, setAllowStitch] = useState(false);
	const [disclose, setDisclose] = useState(false);
	const [yourBrand, setYourBrand] = useState(false);
	const [brandedContent, setBrandedContent] = useState(false);
	const [consent, setConsent] = useState(false);
	const [pending, setPending] = useState(false);

	useEffect(() => {
		if (post.provider !== "discord" || !post.connectionId) return;
		let current = true;
		// Without the names a role in the caption is shown as "@role" and still sent correctly.
		void listAutopostDiscordChannelsAction({ ownerId, id: post.connectionId })
			.catch(() => null)
			.then((result) => {
				if (current && result?.success) setRoles(result.roles);
			});
		return () => {
			current = false;
		};
	}, [ownerId, post.provider, post.connectionId]);

	const readInfo = useCallback(
		() =>
			readTikTokApprovalInfoAction({ ownerId, id: post.id })
				.then((result) => (result.success ? { info: result.info, error: null } : { info: null, error: result.error }))
				.catch(() => ({ info: null, error: "TikTok is not reachable right now. Try again in a moment." })),
		[ownerId, post.id],
	);
	useEffect(() => {
		if (!tiktok) return;
		let current = true;
		void readInfo().then((result) => {
			if (!current) return;
			setInfo(result.info);
			setInfoError(result.error);
		});
		return () => {
			current = false;
		};
	}, [readInfo, tiktok]);
	const retryInfo = async () => {
		setInfoError(null);
		const result = await readInfo();
		setInfo(result.info);
		setInfoError(result.error);
	};

	const branded = disclose && brandedContent;
	const own = disclose && yourBrand;
	/** The text below the consent box changes with branded content, so an earlier consent no longer covers it. */
	const changeBranded = (next: { disclose?: boolean; brandedContent?: boolean }) => {
		const nextBranded = (next.disclose ?? disclose) && (next.brandedContent ?? brandedContent);
		if (next.disclose !== undefined) setDisclose(next.disclose);
		if (next.brandedContent !== undefined) setBrandedContent(next.brandedContent);
		if (nextBranded !== branded) setConsent(false);
		if (nextBranded && privacy === "SELF_ONLY") setPrivacy(null);
	};
	const tooLong = Boolean(info?.clipDurationSeconds && info.clipDurationSeconds > info.maxDurationSeconds);
	const missing = !tiktok ? null : !info ? "" : tooLong ? `This clip is longer than the ${info.maxDurationSeconds} seconds TikTok allows for your account.` : !privacy ? "Choose who can view this video." : disclose && !yourBrand && !brandedContent ? "You need to indicate if your content promotes yourself, a third party, or both." : !consent ? "Agree to TikTok's terms to post." : null;
	const approve = async () => {
		setPending(true);
		const result = await approveAutopostPostAction({
			ownerId,
			id: post.id,
			caption,
			...(limit.title ? { title } : {}),
			...(tiktok ? { tiktok: { privacyLevel: privacy, disableComment: !allowComments, disableDuet: !allowDuet, disableStitch: !allowStitch, brandContent: branded, brandOrganic: own, consent: true } } : {}),
		}).catch(() => null);
		setPending(false);
		if (!result?.success) {
			notify({ title: "Not posted", description: result?.error ?? "Please try again.", color: "danger" });
			return;
		}
		trackProductEvent("autopost_approved", { destination: post.provider });
		notify({ title: "Queued for posting", description: tiktok ? "It can take a few minutes for TikTok to process the video." : undefined, color: "success" });
		onDone();
		onClose();
	};

	return (
		<ControlledModal ariaLabel='Review before posting' isOpen onClose={onClose} size='lg'>
			<Modal.Header>
				<Modal.Heading>Review before posting</Modal.Heading>
			</Modal.Header>
			<Modal.Body className='space-y-4'>
				<PostVideo ownerId={ownerId} post={post} autoLoad={tiktok} />
				{tiktok ? (
					info ? (
						<p className='text-sm'>
							Posting to <span className='font-medium'>{info.nickname}</span> on TikTok
						</p>
					) : null
				) : post.destination ? (
					<p className='text-sm'>
						Posting to <span className='font-medium'>{post.destination}</span>
					</p>
				) : null}
				{limit.title ? (
					<TextField variant='secondary'>
						<Label>Title</Label>
						<Input value={title} maxLength={limit.title} onChange={(event) => setTitle(event.target.value)} />
					</TextField>
				) : null}
				{post.provider === "discord" ? (
					<DiscordCaptionField value={caption} onChange={setCaption} roles={roles} maxLength={limit.caption} />
				) : (
					<TextField variant='secondary'>
						<Label>Caption</Label>
						<TextArea value={caption} maxLength={limit.caption} rows={4} onChange={(event) => setCaption(event.target.value)} />
					</TextField>
				)}
				{tiktok ? (
					infoError ? (
						<Alert status='danger'>
							<Alert.Indicator />
							<Alert.Content>
								<Alert.Title>{infoError}</Alert.Title>
								<div className='mt-2 flex flex-wrap items-center gap-3'>
									<Button size='sm' variant='secondary' onPress={() => void retryInfo()}>
										Retry
									</Button>
									<Link href='/dashboard/automations/tiktok'>Open TikTok settings</Link>
								</div>
							</Alert.Content>
						</Alert>
					) : !info ? (
						<Spinner size='sm' aria-label='Loading TikTok settings' />
					) : (
						<div className='space-y-4'>
							<Select variant='secondary' fullWidth isRequired placeholder='Choose who can view this video' value={privacy} onChange={(value) => setPrivacy(value === null ? null : String(value))} disabledKeys={branded ? ["SELF_ONLY"] : []}>
								<Label>Who can view this video</Label>
								<Select.Trigger>
									<Select.Value />
									<Select.Indicator />
								</Select.Trigger>
								{branded && info.privacyLevels.includes("SELF_ONLY") ? <Description>Branded content visibility cannot be set to private.</Description> : null}
								<Select.Popover>
									<ListBox>
										{info.privacyLevels.map((level) => (
											<ListBox.Item key={level} id={level} textValue={privacyLabels[level] ?? "Another TikTok setting"}>
												{privacyLabels[level] ?? "Another TikTok setting"}
												<ListBox.ItemIndicator />
											</ListBox.Item>
										))}
									</ListBox>
								</Select.Popover>
							</Select>
							<div className='flex flex-wrap gap-4'>
								<Toggle label='Allow comments' isSelected={allowComments} isDisabled={info.commentDisabled} onChange={setAllowComments} />
								<Toggle label='Allow Duet' isSelected={allowDuet} isDisabled={info.duetDisabled} onChange={setAllowDuet} />
								<Toggle label='Allow Stitch' isSelected={allowStitch} isDisabled={info.stitchDisabled} onChange={setAllowStitch} />
							</div>
							<div className='space-y-3'>
								<Toggle label='Disclose video content' isSelected={disclose} onChange={(value) => changeBranded({ disclose: value })} />
								<p className='text-sm text-muted'>Turn this on if the video promotes goods or services in exchange for something of value. It could promote yourself, a third party, or both.</p>
								{disclose ? (
									<div className='space-y-3'>
										<Checkbox variant='secondary' isSelected={yourBrand} onChange={setYourBrand}>
											<Checkbox.Content>
												<Checkbox.Control>
													<Checkbox.Indicator />
												</Checkbox.Control>
												<Label>Your brand</Label>
											</Checkbox.Content>
											<Description>You are promoting yourself or your own business.</Description>
										</Checkbox>
										<Checkbox variant='secondary' isSelected={brandedContent} onChange={(value) => changeBranded({ brandedContent: value })}>
											<Checkbox.Content>
												<Checkbox.Control>
													<Checkbox.Indicator />
												</Checkbox.Control>
												<Label>Branded content</Label>
											</Checkbox.Content>
											<Description>You are promoting another brand or a third party.</Description>
										</Checkbox>
										{own || branded ? <p className='text-sm'>{`Your video will be labeled as "${branded ? "Paid partnership" : "Promotional content"}".`}</p> : null}
									</div>
								) : null}
							</div>
							<Checkbox variant='secondary' isRequired isSelected={consent} onChange={setConsent}>
								<Checkbox.Content>
									<Checkbox.Control>
										<Checkbox.Indicator />
									</Checkbox.Control>
									<Label isRequired>
										By posting, you agree to TikTok&apos;s{" "}
										{branded ? (
											<>
												<Link className='text-accent-soft-foreground underline' href='https://www.tiktok.com/legal/page/global/bc-policy/en' target='_blank' rel='noopener noreferrer'>
													Branded Content Policy
												</Link>{" "}
												and{" "}
											</>
										) : null}
										<Link className='text-accent-soft-foreground underline' href='https://www.tiktok.com/legal/page/global/music-usage-confirmation/en' target='_blank' rel='noopener noreferrer'>
											Music Usage Confirmation
										</Link>
										.
									</Label>
								</Checkbox.Content>
							</Checkbox>
						</div>
					)
				) : null}
			</Modal.Body>
			<Modal.Footer className='flex-wrap items-center'>
				{missing ? (
					<p className='w-full text-sm text-muted' role='status'>
						{missing}
					</p>
				) : null}
				<Button variant='tertiary' onPress={onClose}>
					Cancel
				</Button>
				<Button variant='primary' isDisabled={missing !== null} isPending={pending} onPress={() => void approve()}>
					Post
				</Button>
			</Modal.Footer>
		</ControlledModal>
	);
}
