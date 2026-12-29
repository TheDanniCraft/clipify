# Clipify fake-clip style

Illustrated stand-ins for Twitch clips. Use them in mockups, videos, landing pages, empty states and docs, anywhere a real clip would need somebody's permission.

## What is in here

| File            | Clip title        | Clipped by  | Length |
| --------------- | ----------------- | ----------- | ------ |
| `racing`        | Last lap overtake | pixelmango  | 0:24   |
| `boss-fight`    | 1 HP boss kill    | noodlebyte  | 0:30   |
| `platformer`    | He actually fell  | tiny_waffle | 0:12   |
| `just-chatting` | Chat was right    | mossyfox    | 0:27   |
| `cat-cam`       | The cat did WHAT  | lunarbagel  | 0:18   |
| `football`      | Top corner!!      | zapfruit    | 0:15   |

- `svg/`: editable vectors, import them into Penpot or Figma.
- `../shared/ClipArt.tsx`: the animated originals (`<ClipArt i={0} t={frame} />`). `../shared/ui.tsx` has the clip card, the overlay and the stream window.
- `export.mjs`: rebuilds the SVG files after a change to `ClipArt.tsx`.

## The look in one sentence

Flat vector scenes with one readable moment, a saturated gradient behind it, and no outlines, textures or real brands.

## Rules

1. **One moment per clip.** You should get it in half a second at thumbnail size: overtaking, falling, saving a goal.
2. **Canvas 320 x 180 (16:9).** Keep the action in the middle 60 percent. Bottom right belongs to the length badge.
3. **Three layers.** Gradient background, darker or simpler scenery, bright subject.
4. **Two or three colours lead**, plus one contrast colour for the subject. Every clip owns a different hue, so a grid never looks repetitive.
5. **Simple shapes.** Rectangles with 4 to 6 px corners, circles, short paths. No outlines around characters. White line work only for things like a goal net.
6. **Depth from colour, not effects.** At most one soft ground shadow. No blur, glow, grain or texture inside the art.
7. **Faces stay minimal.** Two dots for eyes, one oval for the mouth, no nose.
8. **Always original.** No real games, characters, logos, streamers or viewer names.

## Palette per clip

| Clip          | Background gradient           | Subject   | Contrast            |
| ------------- | ----------------------------- | --------- | ------------------- |
| racing        | `#1B0B4B` `#8A2BE2` `#FF5FA2` | `#FF3D81` | `#23D5FF` `#FFE27A` |
| boss-fight    | `#2B0A12` `#7A1526` `#FF6A2B` | `#5B1FA8` | `#38D6C4` `#FFE14A` |
| platformer    | `#4CC9FF` `#C8F3FF`           | `#FF5A4E` | `#4FC45B` `#FFCF33` |
| just-chatting | `#40207A` `#160A30`           | `#7C4DFF` | `#FF5FD2`           |
| cat-cam       | `#0D4A52` `#0A2230`           | `#FFB13D` | `#35F0C5` `#F4F1EC` |
| football      | `#0B2A6B` `#1F63C9`           | `#FFD23F` | `#38C167` `#E63950` |

## Clip card

- Surface `#232323`, corner radius 4.5 percent of the card width, hairline border in white at 9 percent.
- Title: Inter 700, 6.8 percent of the card width. Below it "clipped by name" in `#A0A0A0`, 5 percent.
- Length badge: black at 75 percent, 3 percent inset from the bottom right.
- Forgotten or inactive clip: greyscale and about 45 percent darker.

## Motion

- Short loops of 1 to 2 seconds, driven by the frame number, so every render is identical.
- One main movement (car sways, sword swings, keeper dives) and one small one (stars, embers, crowd).

## Copy

- Titles sound like a viewer typed them: short, a bit loud, no full sentence.
- Names are invented, lower case, and never a real Twitch account you know of. Search a new name before publishing it.
- Numbers are sample data. Label the scene "Example stream" when viewer counts are visible.

## Prompt for a new clip

> Draw a flat vector scene as an SVG with viewBox 0 0 320 180. Moment: **[what happens]**. Background: vertical two or three stop gradient in **[hue]**. Middle layer: simple darker scenery. Subject: bright, in **[contrast colour]**, inside the middle 60 percent. Only rectangles with 4 to 6 px corners, circles and short paths. No outlines around characters, no texture, blur or glow. Faces: two dot eyes and an oval mouth. Keep the bottom right corner calm. No real games, brands, characters or people.
