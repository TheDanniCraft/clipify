import { isTrustedClipMediaUrl, readBoundedResponse } from "@lib/clipExport";

// Shared with the render worker (packages/worker), so nothing here may depend on the app.
export function isCompleteMp4(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const kinds = new Set<string>();
	let offset = 0;
	while (offset < bytes.length) {
		if (offset + 8 > bytes.length) return false;
		let size = view.getUint32(offset);
		const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
		let header = 8;
		if (size === 1) {
			if (offset + 16 > bytes.length) return false;
			const large = view.getBigUint64(offset + 8);
			if (large > BigInt(bytes.length)) return false;
			size = Number(large);
			header = 16;
		}
		if (size === 0) size = bytes.length - offset;
		if (size < header || offset + size > bytes.length || (offset === 0 && kind !== "ftyp")) return false;
		kinds.add(kind);
		offset += size;
	}
	return kinds.has("ftyp") && kinds.has("moov") && kinds.has("mdat");
}

export const EXPORT_LIMITS = { file: 32 * 1024 * 1024, media: 128 * 1024 * 1024, providerResponse: 1024 * 1024, archive: 130 * 1024 * 1024 } as const;

export async function downloadMedia(url: string, signal: AbortSignal) {
	for (let redirects = 0; redirects <= 3; redirects++) {
		if (!isTrustedClipMediaUrl(url)) throw new Error("download_unavailable");
		const response = await fetch(url, { signal, redirect: "manual" });
		if (response.status >= 300 && response.status < 400) {
			const location = response.headers.get("location");
			await response.body?.cancel();
			if (!location || redirects === 3) throw new Error("download_unavailable");
			url = new URL(location, url).href;
			continue;
		}
		if (!response.ok) {
			await response.body?.cancel();
			throw new Error(response.status === 404 ? "clip_unavailable" : "provider_error");
		}
		if (Number(response.headers.get("content-length")) > EXPORT_LIMITS.file) {
			await response.body?.cancel();
			throw new Error("file_size_limit");
		}
		let bytes: Uint8Array;
		try {
			bytes = await readBoundedResponse(response, EXPORT_LIMITS.file, signal);
		} catch (error) {
			if (error instanceof Error && error.message === "byte_limit") throw new Error("file_size_limit");
			throw error;
		}
		if (!isCompleteMp4(bytes)) throw new Error("invalid_media");
		return bytes;
	}
	throw new Error("download_unavailable");
}
