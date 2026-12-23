"use client";
import { IconMovie } from "@tabler/icons-react";
import { splitRoleMentions, type AutopostProvider, type DiscordRole, type DiscordStyle } from "@lib/autopost";
import Logo from "@components/logo";

function ClipFrame({ thumbnailUrl, className }: { thumbnailUrl: string | null; className: string }) {
	return <div className={`flex items-center justify-center overflow-hidden bg-default text-muted ${className}`}>{thumbnailUrl ? <img src={thumbnailUrl} alt='' className='size-full object-cover' /> : <IconMovie className='size-8' aria-hidden />}</div>;
}

const RoleName = ({ id, roles }: { id: string; roles: DiscordRole[] }) => <span className='rounded bg-accent-soft px-1 text-accent-soft-foreground'>@{roles.find((role) => role.id === id)?.name ?? "role"}</span>;

/** Shows a post with the text Clipify would send, so a template can be judged before anything goes out. */
export default function AutopostPreview({ provider, text, thumbnailUrl, channel, discord }: { provider: AutopostProvider; text: { title: string; caption: string }; thumbnailUrl: string | null; channel: string; discord: DiscordStyle & { format: "desktop" | "mobile"; roles: DiscordRole[] } }) {
	return (
		<figure className='min-w-0 space-y-2'>
			<figcaption className='text-sm font-medium'>Preview</figcaption>
			{provider === "discord" ? (
				<div className='flex gap-3 rounded-xl border border-default p-4'>
					<div className='flex size-9 shrink-0 items-center justify-center rounded-full bg-default'>
						<Logo width={20} />
					</div>
					<div className='min-w-0 flex-1 space-y-2 text-sm'>
						<p className='flex items-center gap-2 font-medium'>
							Clipify <span className='rounded bg-default px-1 text-xs text-muted'>App</span>
						</p>
						{discord.roleId ? (
							<p>
								<RoleName id={discord.roleId} roles={discord.roles} />
							</p>
						) : null}
						<div className='space-y-3 rounded-lg border border-l-4 border-default p-3' style={{ borderLeftColor: discord.color }}>
							<div className='space-y-1'>
								<p className='text-base font-semibold break-words'>{text.title}</p>
								<p className='break-words whitespace-pre-wrap'>{splitRoleMentions(text.caption).map((part, index) => (part.roleId ? <RoleName key={index} id={part.roleId} roles={discord.roles} /> : part.text))}</p>
							</div>
							<ClipFrame thumbnailUrl={thumbnailUrl} className={`rounded-lg ${discord.format === "desktop" ? "aspect-video w-full" : "mx-auto aspect-[9/16] w-36"}`} />
							<div className='flex flex-wrap gap-2'>
								<span className='inline-flex rounded-lg bg-default px-3 py-1.5 font-medium'>{discord.buttonLabel.trim() || "Watch on Twitch"}</span>
								{discord.moreClips ? <span className='inline-flex rounded-lg bg-default px-3 py-1.5 font-medium'>More clips</span> : null}
							</div>
						</div>
					</div>
				</div>
			) : (
				<div className='overflow-hidden rounded-xl border border-default'>
					<ClipFrame thumbnailUrl={thumbnailUrl} className='aspect-[9/16] max-h-72 w-full' />
					<div className='space-y-1 p-4 text-sm'>
						<p className='text-muted'>@{channel}</p>
						{text.title ? <p className='font-semibold break-words'>{text.title}</p> : null}
						<p className='break-words whitespace-pre-wrap'>{text.caption}</p>
					</div>
				</div>
			)}
		</figure>
	);
}
