import "server-only";
import { z } from "zod";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { userContentStatesTable } from "@/db/schema";
import { compositionSchema, convertLegacyClipLayout, type ClipComposition } from "@lib/clipComposition";
import { templateCompositions, templateCompositionsSchema } from "@lib/clipLayoutTemplate";
import { clipLayoutSchema } from "@lib/clipLayout";

const templatePrefix = "clip-layout-template:v2:";
const overridePrefix = "clip-layout-override:v2:";
const defaultPrefix = "clip-layout-default:v2:";
const defaultKeys = ["template", "desktop", "mobile"].map((key) => defaultPrefix + key);
const legacyKey = "clip-portrait-layout:v1";
const templateSchema = z.object({ composition: compositionSchema, compositions: templateCompositionsSchema.optional() });
const overrideSchema = z.object({ composition: compositionSchema });
type VideoFormat = ClipComposition["format"];
type StoredState = { contentKey: string; state: string };

/** Shows the whole clip. Nobody checked where this creator's camera is, so nothing may be cut off. */
export const defaultAutopostLayout = (format: VideoFormat): ClipComposition => ({ version: 2, format, layers: [{ id: "gameplay", kind: "video", label: "Gameplay", source: { x: 0, y: 0, w: 1, h: 1 }, frame: { x: 0, y: 0, w: 1, h: 1 } }] });

/** The same order as a manual export: the clip's own layout, the chosen template, the creator's default, then Clipify's. */
export function chooseAutopostLayout(rows: StoredState[], layoutId: string | null, clipId: string, format: VideoFormat): ClipComposition {
	const read = <T>(key: string, schema: z.ZodType<T>): T | null => {
		const row = rows.find((entry) => entry.contentKey === key);
		if (!row) return null;
		try {
			const parsed = schema.safeParse(JSON.parse(row.state));
			return parsed.success ? parsed.data : null;
		} catch {
			return null;
		}
	};
	const defaults = ["template", format].map((key) => read(defaultPrefix + key, z.object({ id: z.string() }))?.id);
	for (const id of [layoutId, ...defaults, "legacy"]) {
		if (!id) continue;
		const template = read(templatePrefix + id, templateSchema);
		const legacy = !template && format === "mobile" && id === "legacy" ? read(legacyKey, clipLayoutSchema) : null;
		if (!template && !legacy) continue;
		const override = [`${overridePrefix}${id}:${clipId}:${format}`, `${overridePrefix}${id}:${clipId}`].map((key) => read(key, overrideSchema)?.composition).find((composition) => composition?.format === format);
		return override ?? (template ? templateCompositions(template)[format] : convertLegacyClipLayout(legacy!));
	}
	return defaultAutopostLayout(format);
}

/** Reads the creator's Clip layouts without a session; the automation owner chose them. */
export async function readAutopostLayout(creatorId: string, layoutId: string | null, clipId: string, format: VideoFormat) {
	const key = userContentStatesTable.contentKey;
	const rows = await db
		.select({ contentKey: key, state: userContentStatesTable.state })
		.from(userContentStatesTable)
		.where(and(eq(userContentStatesTable.userId, creatorId), or(sql`starts_with(${key}, ${templatePrefix})`, inArray(key, [...defaultKeys, legacyKey]), and(sql`starts_with(${key}, ${overridePrefix})`, or(sql`${key} like ${`%:${clipId.replace(/[\\%_]/g, "\\$&")}`}`, sql`${key} like ${`%:${clipId.replace(/[\\%_]/g, "\\$&")}:${format}`}`)))));
	return chooseAutopostLayout(rows, layoutId, clipId, format);
}
