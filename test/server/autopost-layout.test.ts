jest.mock("server-only", () => ({}));
jest.mock("@/db/client", () => ({ db: {} }));
import { chooseAutopostLayout, defaultAutopostLayout } from "@/server/autopost/layout";
import { compositionSchema, createClipComposition } from "@lib/clipComposition";
import { defaultClipLayout } from "@lib/clipLayout";

const mobile = (x: number) => {
	const composition = createClipComposition("mobile");
	return { ...composition, layers: composition.layers.map((layer, index) => (index === 0 ? { ...layer, label: `layout-${x}` } : layer)) };
};
const row = (contentKey: string, value: unknown) => ({ contentKey, state: JSON.stringify(value) });
const template = (id: string, x: number) => row(`clip-layout-template:v2:${id}`, { name: id, composition: createClipComposition("desktop"), compositions: { desktop: createClipComposition("desktop"), mobile: mobile(x) } });
const byDefault = row("clip-layout-default:v2:template", { id: "main" });
const name = (composition: ReturnType<typeof chooseAutopostLayout>) => composition.layers[0].label;

it("uses the creator's default layout until the automation picks another one", () => {
	const rows = [template("main", 1), template("other", 2), byDefault];
	expect(name(chooseAutopostLayout(rows, null, "clip", "mobile"))).toBe("layout-1");
	expect(name(chooseAutopostLayout(rows, "other", "clip", "mobile"))).toBe("layout-2");
	// A deleted layout falls back to the default instead of failing the post.
	expect(name(chooseAutopostLayout(rows, "gone", "clip", "mobile"))).toBe("layout-1");
});

it("keeps the layout a creator adjusted for one clip", () => {
	const rows = [template("main", 1), byDefault, row("clip-layout-override:v2:main:clip:mobile", { composition: mobile(3) }), row("clip-layout-override:v2:main:clip", { composition: createClipComposition("desktop") })];
	expect(name(chooseAutopostLayout(rows, null, "clip", "mobile"))).toBe("layout-3");
	expect(name(chooseAutopostLayout(rows, null, "another", "mobile"))).toBe("layout-1");
});

it("falls back to the older saved layout and then to Clipify's", () => {
	expect(chooseAutopostLayout([row("clip-portrait-layout:v1", defaultClipLayout)], null, "clip", "mobile").format).toBe("mobile");
	expect(chooseAutopostLayout([], null, "clip", "mobile")).toEqual(defaultAutopostLayout("mobile"));
	expect(chooseAutopostLayout([{ contentKey: "clip-layout-template:v2:main", state: "{broken" }, byDefault], null, "clip", "mobile")).toEqual(defaultAutopostLayout("mobile"));
});

it("uses the landscape version of the same layout when a post asks for it", () => {
	const wide = { ...createClipComposition("desktop"), watermark: false };
	const rows = [template("main", 1), byDefault];
	expect(chooseAutopostLayout(rows, null, "clip", "desktop").format).toBe("desktop");
	expect(chooseAutopostLayout([...rows, row("clip-layout-override:v2:main:clip:desktop", { composition: wide }), row("clip-layout-override:v2:main:clip:mobile", { composition: mobile(3) })], null, "clip", "desktop")).toEqual(wide);
	expect(chooseAutopostLayout([row("clip-portrait-layout:v1", defaultClipLayout)], null, "clip", "desktop")).toEqual(defaultAutopostLayout("desktop"));
});

it.each(["desktop", "mobile"] as const)("shows the whole clip in %s when the creator never made a layout", (format) => {
	const layout = defaultAutopostLayout(format);
	expect(compositionSchema.parse(layout)).toEqual(layout);
	expect(layout).toMatchObject({ format, layers: [{ kind: "video", source: { x: 0, y: 0, w: 1, h: 1 } }] });
});
