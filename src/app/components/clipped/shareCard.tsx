"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@heroui/react";
import { Segment } from "@heroui-pro/react";
import { IconDownload, IconShare } from "@tabler/icons-react";
import type { ClippedRecap } from "@lib/clipped/types";
import { useRecapFormat } from "./format";
import { drawShareImage, shareSizes, type ShareImages, type ShareLayout, type ShareShape } from "./shareImage";
import { saveShareFile } from "./shareFile";
import RecapLink, { type RecapSharing } from "./recapLink";
import styles from "./clipped.module.css";

export type SharePictureProps = { recap: ClippedRecap; images: ShareImages | null; layout: ShareLayout };

export function SharePicture({ recap, images, layout, shape, className = "" }: SharePictureProps & { shape: ShareShape; className?: string }) {
	const format = useRecapFormat();
	const canvas = useRef<HTMLCanvasElement>(null);
	const before = useRef<HTMLCanvasElement>(null);
	const drawn = useRef<string | null>(null);
	useEffect(() => {
		if (!canvas.current || !before.current || !images) return;
		// The old layout stays on top and fades out, so the picture changes without a jump.
		const fades = drawn.current !== null && drawn.current !== layout && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (fades) {
			before.current.width = canvas.current.width;
			before.current.height = canvas.current.height;
			before.current.getContext("2d")?.drawImage(canvas.current, 0, 0);
			before.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: "ease-out", fill: "forwards" });
		}
		drawn.current = layout;
		drawShareImage(canvas.current, { recap, shape, layout, images, format });
	}, [recap, shape, layout, images, format]);
	const [width, height] = shareSizes[shape];
	const look = { width, height, className: `col-start-1 row-start-1 h-auto max-w-full ${className}`, style: { aspectRatio: `${width} / ${height}` } };
	return (
		<div className='grid size-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center'>
			<canvas ref={canvas} role='img' aria-label={`Your Clipped ${recap.year} picture`} {...look} />
			<canvas ref={before} aria-hidden='true' {...look} className={`pointer-events-none opacity-0 ${look.className}`} />
		</div>
	);
}

/** The last card: the year in one picture and the ways to pass it on. */
export default function ShareCard({ setLayout, onShare, sharing, ...picture }: SharePictureProps & { setLayout: (layout: ShareLayout) => void; onShare: () => void; sharing: RecapSharing }) {
	const format = useRecapFormat();
	const [hasFailed, setHasFailed] = useState(false);
	const download = () =>
		saveShareFile({ ...picture, shape: "wide", format }).then(
			() => setHasFailed(false),
			() => setHasFailed(true),
		);
	return (
		<div className={`m-auto flex w-full flex-col gap-6 ${styles.page}`}>
			<div className='flex w-full flex-wrap items-center justify-between gap-4'>
				<h2 className={`text-4xl font-bold leading-[1.05] tracking-tight md:text-5xl ${styles.rise}`}>Your year in one picture</h2>
				<div className='flex flex-wrap items-center gap-3'>
					<Segment aria-label='Picture layout' selectedKey={picture.layout} onSelectionChange={(key) => setLayout(key as ShareLayout)}>
						<Segment.Item id='dashboard'>Dashboard</Segment.Item>
						<Segment.Item id='poster'>Poster</Segment.Item>
					</Segment>
					<div className='flex gap-3'>
						<Button size='lg' variant='secondary' isDisabled={!picture.images} onPress={() => void download()}>
							<IconDownload className='size-5' />
							Download
						</Button>
						<Button size='lg' isDisabled={!picture.images} onPress={onShare}>
							<IconShare className='size-5' />
							Share
						</Button>
					</div>
				</div>
			</div>
			{hasFailed ? (
				<p role='alert' className='text-danger'>
					The picture couldn&apos;t be saved. Try the other layout.
				</p>
			) : null}
			<div className={styles.rise}>
				<SharePicture {...picture} shape='wide' className='max-h-[calc(var(--stage)*0.7)] w-auto rounded-xl shadow-overlay' />
			</div>
			<RecapLink sharing={sharing} />
		</div>
	);
}
