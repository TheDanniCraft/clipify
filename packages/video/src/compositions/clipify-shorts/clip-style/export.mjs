// Regenerates svg/ after a change to ../shared/ClipArt.tsx. Run from packages/video: bun src/compositions/clipify-shorts/clip-style/export.mjs
import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClipArt } from "../shared/ClipArt.tsx";

// [file, clip index, frame that reads best as a still]
const clips = [
	["racing", 0, 40],
	["boss-fight", 1, 12],
	["platformer", 2, 12],
	["just-chatting", 3, 12],
	["cat-cam", 4, 14],
	["football", 5, 24],
];
for (const [name, i, t] of clips) {
	const svg = renderToStaticMarkup(createElement(ClipArt, { i, t }), { identifierPrefix: name.replace(/\W/g, "") })
		.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" ')
		.replace(' style="width:100%;height:100%;display:block"', "");
	writeFileSync(new URL(`./svg/${name}.svg`, import.meta.url), svg);
}
