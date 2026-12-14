"use client";

import LocalizedDate from "@components/localizedDate";
import Logo from "@components/logo";
import type { MemberProfile } from "@lib/membership";
import { formatMemberNumber } from "@lib/membershipFormat";
import { memberAvatarUrl } from "@lib/memberCardLinks";
import { useState } from "react";
import FoilCard from "./FoilCard";
import styles from "./MemberCard.module.css";

export default function MemberCard({ profile }: { profile: MemberProfile }) {
	const featuredBadge = profile.badges[0]?.name ?? "Clipify Member";
	const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
	const avatar = memberAvatarUrl(profile.avatar);

	return (
		<FoilCard label={`${profile.username}'s Clipify Member Card`}>
			<div className='flex items-center justify-between gap-3'>
				<div className='flex items-center gap-2.5 text-lg font-bold tracking-tight'>
					<Logo size={32} aria-hidden='true' />
					Clipify
				</div>
				<span className={styles.edition}>MEMBER CARD</span>
			</div>

			<div className={styles.identity}>
				<div className={styles.avatarRing}>
					{avatar && failedAvatar !== avatar ? (
						// eslint-disable-next-line @next/next/no-img-element -- Small Twitch avatar; same source is used by the export renderer.
						<img src={avatar} alt={`${profile.username}'s avatar`} width={96} height={96} onError={() => setFailedAvatar(avatar)} draggable={false} className={styles.avatar} />
					) : (
						<span className={styles.avatarFallback} aria-label={`${profile.username}'s avatar`}>
							{profile.username.slice(0, 2).toUpperCase()}
						</span>
					)}
				</div>
				<p className={styles.username} title={profile.username}>
					{profile.username}
				</p>
				<p className={styles.badge}>{featuredBadge}</p>
			</div>

			<div>
				<div className={styles.rule} />
				<dl className='grid grid-cols-2 gap-3'>
					<div>
						<dt className={styles.label}>Joined</dt>
						<dd className={styles.value}>{<LocalizedDate value={profile.joinedAt} timeZone='UTC' />}</dd>
					</div>
					<div className='text-right'>
						<dt className={styles.label}>Member</dt>
						<dd className={styles.value}>{formatMemberNumber(profile.memberNumber)}</dd>
					</div>
				</dl>
				<p className={styles.footer}>YOUR MOMENTS. YOUR COMMUNITY.</p>
			</div>
		</FoilCard>
	);
}
