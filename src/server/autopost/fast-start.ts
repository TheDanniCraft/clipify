import "server-only";
import { BufferSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output } from "mediabunny";

/** Moves the index to the front without encoding again, so players start at once and TikTok accepts the file. */
export async function fastStart(bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
	const input = new Input({ source: new BufferSource(bytes), formats: [MP4] });
	try {
		const target = new BufferTarget();
		const conversion = await Conversion.init({ input, output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }), copy: { mode: "forced" } });
		if (!conversion.isValid || conversion.discardedTracks.length) throw new Error("render_failed");
		const cancel = () => void conversion.cancel();
		signal.throwIfAborted();
		signal.addEventListener("abort", cancel, { once: true });
		try {
			await conversion.execute();
		} finally {
			signal.removeEventListener("abort", cancel);
		}
		if (!target.buffer) throw new Error("render_failed");
		return new Uint8Array(target.buffer);
	} finally {
		input.dispose();
	}
}
