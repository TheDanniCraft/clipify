# Campaigns

Campaigns live in the CMS (PocketBase) in the collection `campaigns`. The app reads them at most once a minute, and every page works without them when the CMS is down. The older collection `campaign_offers` is no longer read.

## Fields

- `name`: only for you.
- `slug`: its short name in links.
- `isEnabled`, `startAt`, `endAt`: when it runs. Without an end it runs until you switch it off.
- `priority`: every place shows one campaign, and the highest number wins.
- `places`: where it shows.
  - `landing`: the floating banner on the landing page.
  - `pricing`: the card with the countdown on the landing page, the lower prices, and the coupon applied by itself at checkout.
  - `dashboard`: the banner in the dashboard.
  - `gifts`: people can choose its gift themes.
- `title`, `text`, `buttonLabel`, `icon`: what it says. The icon is one emoji or the code of one small SVG with a `viewBox`, up to 20,000 characters. An SVG can move with CSS in a `<style>` tag, like the tree of the `christmas` campaign. The tree is based on Microsoft's Fluent Emoji (MIT license).
- `offerCode`: a coupon that exists in Creem. The lower prices are worked out from it. Without `pricing` it only works through the link of the campaign.
- `giftThemes`: the looks people can choose for gifts, besides the classic one. The first one in the list is chosen at the start.

A coupon campaign needs a code and `pricing`, and no gift themes. A gift campaign needs `gifts` and at least one gift theme, and no code.

## Gift themes

Themes live in the code, in [giftThemes.ts](../src/app/lib/giftThemes.ts), with one drawing each in [public/gifts](../public/gifts). A gift remembers its theme by the `id`, so it keeps its look when the campaign is over. Never remove a theme or change its `id`: gifts with an unknown theme get the classic look.

To add one:

1. Copy an entry in `GIFT_THEMES` and give it a new `id`. TypeScript checks that nothing is missing.
2. Add its drawing as `public/gifts/<id>.svg`.
3. Run `node scripts/gift-scenes.mjs`, also after every change of a drawing, and add the new scene to `scenes` in [giftScene.tsx](../src/app/components/gift/giftScene.tsx). The script splits the drawing into still pictures and moving parts in [scenes](../src/app/components/gift/scenes). Browsers then only move small pictures, instead of drawing the whole scene for every frame.
4. Run `bun run test test/app/lib/giftThemes.test.ts`. It checks the colors, the shapes and the drawing, and its list of ids needs the new one.
5. After the release, add the `id` to the choices of the field `giftThemes` in the CMS, and choose it in the campaign. Raise the number of allowed choices there too.

### Words

- `present`: ends the sentence "Daniel sent you a ...".
- `greeting`: starts the text of a free gift. It can be empty.
- `title` and `text`: the window where people buy a gift.
- `example`: the hint in the message field.

### Colors

- `sky`: from the top to the horizon. White text has to be readable on it.
- `ground`: below the present, where the buttons are. `isGroundLight` is true when dark text is readable on it.
- `accent`: buttons and selected fields. `null` keeps Clipify's own color. White text has to be readable on it.
- `paper` (2), `print`, `ribbon`, `knot`, `inside`: the wrapping paper, the pattern on it, the ribbon, its knot and the inside of the box.
- `card` (3), `edge` (3), `word`, `label`: the gift card, its border, the word "Pro" and the small text.
- `confetti`: the colors that fly out of the box.

### Shapes

SVG path data. `print` is the pattern on the paper and sits in a box of 24 by 24. `twinkle` (around the present) and `confetti` go from -8 to 8. Without `confetti` it is paper strips. `areLines` is true when the print and the twinkles are lines instead of filled shapes.

### Drawing

One SVG that fills the space behind the present and the text.

- The outer `<svg>` has `width="100%" height="100%"` and no `viewBox`.
- The scene goes into an inner `<svg width="100%" height="100%" viewBox="0 -300 1200 600" preserveAspectRatio="xMidYMax slice">`. The ground starts at about y 230, and the present stands in the middle at x 600. Phones only show about x 460 to 740.
- Leave the sky transparent, its colors come from `sky`. Keep the area behind the text calm, and end the ground in the first color of `ground`.
- It must never feel static: everything that would move in real life moves, with CSS in a `<style>` tag, like snow, lights, flames and candles. Weather stays outside. Stop the movement for people who don't want movement with `@media (prefers-reduced-motion:reduce)`.
- The theme picker shows it very small. Hide small details there with `@media (max-height:100px)`, and stop the movement below 60px.
- It is shown as a picture, so scripts, outside images and web fonts don't work.
