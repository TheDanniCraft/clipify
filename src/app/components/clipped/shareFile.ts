import type { RecapFormat } from "./format";
import type { SharePictureProps } from "./shareCard";
import { drawShareImage, type ShareShape } from "./shareImage";

type Picture = SharePictureProps & { shape: ShareShape; format: RecapFormat };

export const createShareFile = ({ recap, images, layout, shape, format }: Picture) =>
	new Promise<Blob>((resolve, reject) => {
		const canvas = document.createElement("canvas");
		if (images) drawShareImage(canvas, { recap, shape, layout, images, format });
		canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png");
	});

export async function saveShareFile(picture: Picture) {
	const { recap, shape } = picture;
	const link = document.createElement("a");
	link.href = URL.createObjectURL(await createShareFile(picture));
	link.download = `clipped-${recap.year}-${recap.creator.name.replace(/[^a-z0-9_-]/gi, "_")}${shape === "square" ? "-square" : ""}.png`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
