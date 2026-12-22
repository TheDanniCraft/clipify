import { compositionDimensions, compositionRectPixels, type ClipComposition } from "@lib/clipComposition";
// Keep native reference rendering available to tests without exposing a server video-render endpoint.
export function compositionGraph(layout: ClipComposition, assets: Record<string, Buffer>, frameRate = 30) {
	const { width, height } = compositionDimensions(layout.format),
		videos = layout.layers.filter((layer) => layer.kind === "video"),
		logos = layout.layers.filter((layer) => layer.kind === "logo");
	const filters: string[] = [],
		inputs: string[] = [];
	const images: Buffer[] = [];
	const imageInput = (bytes: Buffer) => {
		const fd = 3 + images.length;
		images.push(bytes);
		inputs.push("-f", "image2pipe", "-c:v", "png", "-max_pixels", "1000000", "-threads", "1", "-i", `pipe:${fd}`);
	};
	// Clips have no transparency, so the picture stays in the format it is decoded from and encoded to; only widgets and logos carry alpha.
	const color = "out_color_matrix=bt709:out_range=tv";
	const opaque = "format=yuv420p,setparams=range=tv:colorspace=bt709";
	const withAlpha = "format=yuva420p,setparams=range=tv:colorspace=bt709";
	let inputIndex = 1;
	if (logos.length) {
		imageInput(assets[logos[0].id]);
		filters.push(`[${inputIndex++}:v]format=rgba,tpad=stop_mode=clone:stop=-1,split=${logos.length}${logos.map((_, index) => `[logo${index}]`).join("")}`);
	}
	// Dropping to the output frame rate first spares every later step the frames that are not shown.
	// The start time repeats the first frame when the video begins after the audio, so no clip opens on black.
	const frames = `[0:v]fps=${frameRate}:start_time=0`;
	if (videos.length) {
		filters.push(`${frames}${videos.length > 1 ? `,split=${videos.length}` : ""}${videos.map((_, index) => `[video${index}]`).join("")}`);
		filters.push(`color=c=black:s=${width}x${height}:r=${frameRate},setsar=1,${opaque}[base]`);
	} else filters.push(`${frames},scale=${width}:${height}:${color},setsar=1,${opaque},drawbox=color=black:t=fill[base]`);
	let previous = "base",
		videoIndex = 0,
		logoIndex = 0;
	for (const [index, layer] of layout.layers.entries()) {
		const { w, h, x, y } = compositionRectPixels(layer.frame, width, height);
		const label = `layer${index}`;
		let position = `x=${x}:y=${y}`;
		if (layer.kind === "video") {
			const c = layer.source;
			filters.push(`[video${videoIndex++}]crop=w='max(2,trunc(iw*${c.w}/2)*2)':h='max(2,trunc(ih*${c.h}/2)*2)':x='trunc(iw*${c.x}/2)*2':y='trunc(ih*${c.y}/2)*2',scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:${color},setsar=1,${opaque}[${label}]`);
			// Centred without padding, so layers below stay visible beside it; even offsets keep the colours aligned.
			position = `x='${x}+trunc((${w}-w)/4)*2':y='${y}+trunc((${h}-h)/4)*2'`;
		} else if (layer.kind === "logo") {
			filters.push(`[logo${logoIndex++}]scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black@0,scale=${color},setsar=1,${withAlpha}[${label}]`);
		} else {
			imageInput(assets[layer.id]);
			filters.push(`[${inputIndex++}:v]scale=${color},${withAlpha},tpad=stop_mode=clone:stop=-1[${label}]`);
		}
		const output = `composite${index}`;
		filters.push(`[${previous}][${label}]overlay=${position}:shortest=1:eof_action=repeat[${output}]`);
		previous = output;
	}
	return { filters, output: previous, inputs, images };
}
