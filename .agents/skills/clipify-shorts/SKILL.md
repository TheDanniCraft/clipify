---
name: clipify-shorts
description: Make narrated Clipify promo and explainer shorts (TikTok, YouTube Shorts, Reels, feed, landscape) in the established Clipify style, and prepare or schedule the posts. Use for any new Clipify social video, a new cut or format of an existing one, new narration or voice samples, covers, fake clip art, or a social media content plan.
---

# Clipify shorts

Act as Clipify's social media agency: propose the idea, write the script, build the video, check it, then show it. The user approves every video before anything is scheduled or published.

Everything lives in `packages/video`. Read its `AGENTS.md` and `PRODUCTION_GUIDE.md` first; both apply here.

| Path                                                  | Content                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/compositions/clipify-shorts/<video>/`            | one folder per video: `script.json`, `words.json`, `timeline.ts`, scenes, `CUE_SHEET.md` |
| `src/compositions/clipify-shorts/shared/`             | colours, easing, format placement, safe zone, fake clips, UI parts                       |
| `src/compositions/clipify-shorts/clip-style/STYLE.md` | rules and prompt for illustrated fake clips                                              |
| `scripts/clipify-shorts/`                             | setup, voice, stills, render                                                             |

## New computer

Needs Bun, Python 3.10 or newer and FFmpeg. From `packages/video`:

```sh
bun install
bun run shorts:setup
```

This downloads the font, music, sound effects and voice model (about 360 MB, checksum verified) and generates the narration. None of it is committed. Do not commit audio, video, fonts or models; add a source with its checksum and licence to `scripts/clipify-shorts/assets.json` instead.

## Make a video

1. **Check the facts.** Only show features that are live in the latest release. Verify them in the code of that release, including which plan they need. Say so when a feature needs Pro.
2. **Write the script.** 15 to 45 seconds (TikTok: 15 to 20), one problem, one answer, hook in the first second. Copy the folder of the closest existing video and edit `script.json`: the `voice`, and one `[id, caption text, spoken text]` per line. Spell out what the voice should say, for example "Clipify dot U S".
3. **Record.** `bun run shorts:voice <video>` writes the WAV files and `words.json`. Check the printed transcript for misheard words.
4. **Build.** Put narration starts and lengths, scene boundaries, music and the total in `timeline.ts`. Pin visuals and sounds to spoken words with `at(id, wordIndex)`, never to guessed timestamps. Register the video in `Compositions.tsx`.
5. **Look at it.** `bun run shorts:stills <Video>-9x16:20,140,300 --safe` writes a contact sheet with the covered areas in red. Check all three formats and the frames around every scene change.
6. **Render.** `bun run shorts:render <Video>` writes 9:16, 4:5 and 16:9, each with and without music, plus covers to `out/clipify-shorts/<Video>/`.
7. **Check the files.** Watch a dense frame sheet, transcribe the final mix, confirm about -14 LUFS, and have a fresh reviewer look at the result.
8. **Show it** to the user with the draft post texts, and wait for approval.

## TikTok, Shorts and Reels: tell a story

Start from `clipped-story/` for these channels. The polished product tour (`clipped/`, `clips-once/`) fits feeds, Reddit, LinkedIn and landscape.

- Somebody tells a small story with a question, a wrong guess, a twist and a punchline. The product is the tool in the story, the logo is not the opening.
- Layout of a Twitch clip: illustrated streamer (`Streamer.tsx`) on top, screen below, captions on the seam, one plain title box. Full-screen face for the reactions.
- Bright colours, a face and movement in the first frame. A new picture every two to three seconds.
- Stop the music for the twist. Fill the area behind the post caption with decoration.
- Register such a video with `only: "9x16"` and render it with `bun run shorts:render <Video> 9x16`.

## House style

- English narration and text.
- Vary voice and music, keep the look. The feed should feel like a real social team made it, not like one template on repeat. Never use the voice or the track of the previous video again. The colours, type, captions and fake clips are what stay recognisable.
- Voices: `af_heart`, `am_fenrir` and `am_puck`; `am_michael` is acceptable. Do not use `af_bella`. Set `voice` in `script.json`; listen first with `bun run shorts:voice <video> --try am_puck`. Join two names with `+` to blend them (`af_heart+am_puck`), which gives a new voice; `speed` is optional (default 1.12).
- Give every sentence its own line in `script.json` and leave 0.35 to 0.55 seconds between them in `timeline.ts`. Never squeeze or stretch finished recordings, it makes voices sound hoarse.
- Music: pick a track whose mood fits the topic and change the genre between videos. Add it to `assets.json`, check that it has no vocals, and match its level with `gain`.
- Also vary the hook type, for example a question, a claim or a direct tip.
- Product tours: dark background, Clipify purple, large Inter headlines, word-by-word captions with one lilac keyword. Stories: bright purple and pink, yellow keyword.
- Invented channels, names and numbers are welcome and may look good. Label a scene "Example stream" or "example channel" when it shows numbers. Never use real streamers, games or viewer names.
- Say "your streaming software", not a product name, in narration.
- One idea per scene, then a moment to read it. In product tours the next scene enters while the last one leaves; no empty frames in between.
- No watermark. Real platform logos are fine when the feature supports that platform.
- Do not promise what is not live. Check the state of automatic TikTok and Instagram posting before mentioning it.

## Safe zone

In 9:16, keep text, logos and controls out of the top 288, right 140, bottom 422 and left 65 pixels of 1080 x 1920. Backgrounds and decoration may fill them. `shared/format.ts` holds the values and places the stage accordingly. TikTok publishes no fixed numbers for organic posts, so these are the strictest organic values we found. Ads need more room.

## Posts

- Channels: TikTok and YouTube Shorts are the main channels (about three videos a week, same video on both). One longer YouTube tutorial a month. Instagram and LinkedIn only for the best videos and bigger news. The Clipify subreddit for news. Google Business takes images only.
- Scheduling runs through the SocialBu connector. List the accounts and existing posts first; use the Clipify accounts, never a personal profile unless the user names it.
- `scheduled_at` is UTC. The user thinks in Europe/Berlin. Do not put two videos on one channel on the same day.
- Upload with `create_media_upload`, then PUT the file with the returned headers. Set the cover, turn off link shortening, and mark TikTok and Instagram posts as AI generated. On TikTok also disclose own-brand content.
- Read the created post back and report the channel and German time. Never publish a test post on a live channel.
- Keep content plans, post dates and account details out of this public repository.
