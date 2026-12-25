"use client";

import { type CSSProperties, useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";

type Part = {
	image: number;
	move: number;
	duration: number;
	delay: number;
	opacity?: number;
	/** Only there because it moves, like snow. */
	isExtra?: boolean;
	/** Too much for a low scene. */
	isDense?: boolean;
	/** Left, top, width and height in percent of the area around it. */
	place?: number[];
	origin?: number[];
	turn?: number[];
	parts?: Part[];
	/** Crosses the whole height, starting from the top or the bottom. The box is in pixels. */
	falls?: { left: string; isFromBottom: boolean; box: number[] };
};
/** Parts that are only visible inside an area, like snow behind a window. */
type Pane = { window: true; place: number[]; parts: Part[] };
type Still = { image: number; move?: undefined };
/** Made by `scripts/gift-scenes.mjs` from the drawing of a theme. */
export type GiftLayers = { drawing: string; images: string[]; moves: Keyframe[][]; layers: (Still | Part | Pane)[] };

const boxStyle = ([left, top, width, height]: number[], unit: "%" | "px"): CSSProperties => ({ left: `${left}${unit}`, top: `${top}${unit}`, width: `${width}${unit}`, height: `${height}${unit}` });

/** The place where the present stands, in layers. Browsers move the small parts without drawing the big picture again. */
export default function GiftLayers({ scene }: { scene: GiftLayers }) {
	const area = useRef<HTMLDivElement>(null);
	const isStill = useReducedMotion();
	useEffect(() => {
		if (!area.current || isStill) return;
		const running = [...area.current.querySelectorAll<HTMLElement>("[data-move]")].map((part) => {
			const { move, duration, delay } = part.dataset;
			return part.animate(scene.moves[Number(move)], { duration: Number(duration), delay: Number(delay), iterations: Infinity });
		});
		return () => running.forEach((animation) => animation.cancel());
	}, [scene, isStill]);

	// eslint-disable-next-line @next/next/no-img-element -- small drawings from the code, nothing to optimize.
	const picture = (image: number, className: string, style?: CSSProperties) => <img alt='' draggable={false} src={`data:image/svg+xml,${encodeURIComponent(scene.images[image])}`} className={`absolute max-w-none ${className}`} style={style} />;
	const partOf = ({ image, move, duration, delay, opacity, isExtra, isDense, place, origin, turn, parts, falls }: Part, index: number) => {
		const hidden = `${isExtra ? "motion-reduce:hidden [@container(max-height:100px)]:hidden" : ""} ${isDense ? "[@container(max-height:300px)]:hidden" : ""}`;
		const moving = { "data-move": move, "data-duration": duration, "data-delay": delay };
		if (falls) {
			const [left, top, width, height] = falls.box;
			return (
				<div key={index} {...moving} className={`absolute inset-y-0 w-0 ${hidden}`} style={{ left: falls.left }}>
					{picture(image, "", { left, top: falls.isFromBottom ? `calc(100% + ${top}px)` : top, width, height })}
				</div>
			);
		}
		const content = (
			<>
				{picture(image, "inset-0 size-full")}
				{parts?.map(partOf)}
			</>
		);
		const style = { transformOrigin: origin?.map((value) => `${value}%`).join(" "), opacity };
		if (!turn) {
			return (
				<div key={index} {...moving} className={`absolute ${hidden}`} style={{ ...boxStyle(place!, "%"), ...style }}>
					{content}
				</div>
			);
		}
		return (
			<div key={index} className={`absolute origin-top-left ${hidden}`} style={{ ...boxStyle(place!, "%"), transform: `matrix(${turn.join(",")},0,0)` }}>
				<div {...moving} className='absolute inset-0' style={style}>
					{content}
				</div>
			</div>
		);
	};

	return (
		<div ref={area} aria-hidden='true' className='pointer-events-none absolute inset-0 @container-size overflow-hidden'>
			{scene.layers.map((layer, index) => {
				const isPane = "window" in layer;
				if (!isPane && layer.move === undefined) return <div key={index}>{picture(layer.image, "inset-0 size-full")}</div>;
				if (!isPane && layer.falls) return partOf(layer, index);
				// The scene fills the area like a cover picture that stands on the ground.
				return (
					<div key={index} className='absolute bottom-0 left-1/2 aspect-2/1 w-[max(100cqw,200cqh)] -translate-x-1/2'>
						{isPane ? (
							<div className='absolute overflow-hidden' style={boxStyle(layer.place, "%")}>
								{layer.parts.map(partOf)}
							</div>
						) : (
							partOf(layer, index)
						)}
					</div>
				);
			})}
		</div>
	);
}
