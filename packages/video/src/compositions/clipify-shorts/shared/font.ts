import { useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";
export const useFont = () =>
	useState(() => {
		const h = delayRender("inter");
		const f = new FontFace("Inter", `url(${staticFile("clipify-shorts/fonts/inter.woff2")})`, { weight: "100 900" });
		f.load().then((x) => {
			(document.fonts as unknown as Set<FontFace>).add(x);
			continueRender(h);
		});
		return h;
	});
