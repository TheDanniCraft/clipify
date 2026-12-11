import { useEffect, useMemo, useState } from "react";
import type { ClippedRecap } from "@lib/clipped/types";
import { shareImageUrls, type ShareImages } from "./shareImage";
import { SHARE_FONT } from "./sharePen";

const load = (url: string) =>
	new Promise<[string, HTMLImageElement] | null>((resolve) => {
		const image = new Image();
		// Without permission to read the pixels the browser would block the download.
		image.crossOrigin = "anonymous";
		image.onload = () => resolve([url, image]);
		image.onerror = () => resolve(null);
		image.src = url;
	});

/** Canvas text doesn't wait for fonts. Without it the picture still works in the system font. */
async function loadFont() {
	if ([...document.fonts].some((font) => font.family.replaceAll('"', "") === SHARE_FONT.family)) return;
	const font = new FontFace(SHARE_FONT.family, SHARE_FONT.source, { weight: SHARE_FONT.weight });
	await font.load().then(
		() => document.fonts.add(font),
		() => undefined,
	);
}

/** Everything the picture needs, loaded once the viewer may share. Missing pictures are left out. */
export function useShareImages(recap: ClippedRecap, isEnabled: boolean) {
	const urls = useMemo(() => (isEnabled ? shareImageUrls(recap) : null), [recap, isEnabled]);
	const [images, setImages] = useState<ShareImages | null>(null);
	useEffect(() => {
		if (!urls) return;
		let current = true;
		void Promise.all([Promise.all(urls.map(load)), loadFont()]).then(([loaded]) => {
			if (current) setImages(new Map(loaded.filter((entry) => entry !== null)));
		});
		return () => {
			current = false;
		};
	}, [urls]);
	return images;
}
