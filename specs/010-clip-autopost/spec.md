# Feature spec: Clip Autopost (first Creator Automation)

Status: draft, 2026-12-21. Not started. Base: `origin/master` at `25ace0bd`.

## Goal

After every stream, Clipify picks the stream's best clips and posts them for the streamer: as YouTube Shorts, TikToks, Instagram Reels, and into the streamer's Discord through Clipify's own Discord bot. The streamer sets it up once; each post carries the streamer's credit, and on Free also Clipify's.

## Why

Broad demand research (December 2026) ranked "find my best moments and get them off Twitch" as the strongest need around clips, across independent sources:

- Reddit (4,219 posts in streamer subs): finding and making clips for socials is the largest theme (268 threads, 2,623 comments), followed by clips to TikTok/Shorts/vertical (207 threads, 5.5k upvotes). Recurring pains: "I don't know what to clip", scrubbing VODs takes too long, reposters crop the streamer's name.
- Twitch UserVoice: TikTok-style vertical clips 442 votes, auto export to YouTube 144, MP4 access 1,094 (now shipped as the clip download API). Clip events/notifications 424 developer votes; the most viewed Streamer.bot clip extension posts new clips to Discord (13.6k views).
- Tutorials: repurposing videos reach 25k to 110k views and are still produced in 2026.
- Twitch: only about 1 in 4 streamers make and share clips after a stream; clips feed views doubled in 2026. Twitch's Recaps Spotlight posts clips to Instagram and YouTube, but only for Partners and the streamer does not pick the clips.
- Competitors charge 15 to 40 USD a month for AI clipping and auto posting (Opus, StreamLadder, Eklipse, Restream AI Clips). Clipify Pro is 2 EUR a month.

Twitch now gives away basic AI clipping, vertical crop and captions. The edge is not creating clips but curating the clips a channel already has, crediting the streamer, and distributing them. That fits Clipify's model of working with existing Twitch clips. Every posted clip also puts Clipify in front of new audiences.

## Success

- 30% of streamers with an enabled automation have at least one clip posted per week.
- Fewer than 5% of autoposted clips are deleted or reported as wrong by the streamer.
- The autopost paywall becomes a top three paywall trigger with a CTA rate above the current filter paywall (8 clicks on 524 impressions).
- Every metric is segmented by sign-up source (website login vs AI app OAuth); 58% of recent sign-in starts come from AI app connectors and mostly are not streamers.

## Non goals

- Editing VODs or a general video editor.
- Creating Twitch clips automatically from chat activity (see US6, suggestions only).
- Replacing Twitch Auto Clips; they simply count as clips of the stream.
- Kick or YouTube Live as sources in the first releases.

## Roadmap fit

The public roadmap's only planned item is "Creator Automations: automate repeatable Clipify tasks and creator workflows" (Q4 2026, no feature list), and the dashboard sidebar already shows a disabled "Automations, coming soon" entry (`src/app/components/dashboardShell.tsx`). Clip Autopost ships as the first automation:

- An Automations page replaces the disabled entry. Each automation is a trigger, a selection and one or more destinations, with an on or off switch and run history.
- First automation: "When a stream ends, post the best clips".
- Later automations reuse the trigger, selection and destinations: "Every week, post the best clips of the week", "When a stream ends, add its best clips to a playlist" (fresh clips for the BRB overlay), "Every week, refresh a gallery or Creator Page highlight".

## What already exists on master

- Stream library: `/dashboard/streams` and `/dashboard/streams/[videoId]` with a "Stream moments" timeline (`src/app/components/creator/streamMoments.tsx`, `src/server/creator-broadcasts`).
- Moment grouping: `groupStreamMoments` (`src/app/lib/streamMoments.ts`) merges clips whose VOD offsets overlap by at least half and sorts each moment's clips by views.
- Clip crawler and cache (`src/server/clip-crawler`, `src/server/clip-cache.ts`).
- Clip export pipeline with layouts, vertical (mobile) output, batching and a watermark option (`src/server/clip-export.ts`, `src/app/lib/clipExportPlan.ts`, `src/app/components/creator/*`), using the Twitch clip download API with `channel:manage:clips`, already a required login scope.
- Google connection for the Runner with `youtube.force-ssl` and offline access, already approved by Google (`docs/google-connections.md`, `docs/runner-provider-connections.md`). This scope also allows `videos.insert`, so YouTube uploads need no new sensitive scope.
- EventSub webhooks (`src/app/eventsub/route.ts`) for chat messages and channel point redemptions; no `stream.online` or `stream.offline` yet.
- Clipper name in clip metadata (`creator_name`); Umami product events via `trackProductEvent`.
- No Discord integration yet (only share links).

## Platform constraints

| Destination       | What is allowed                                                                                                                                                                                                                 | Approval needed before public launch                                                                                                                                                                        | Fit                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Discord (own bot) | Fully automatic posts into a channel the streamer picks                                                                                                                                                                         | None to start. An unverified bot cannot join more than 100 servers, so apply for Discord bot verification once it approaches that (verification opens at 75 servers)                                        | Fully automatic              |
| YouTube Shorts    | Fully automatic upload via `videos.insert`, public, unlisted or scheduled                                                                                                                                                       | Existing `youtube.force-ssl` approval covers the scope. Default quota is about 100 uploads a day per project (quota calculator: 1,600 units per insert); request a quota extension when usage approaches it | Fully automatic              |
| Instagram Reels   | Fully automatic publishing via the Content Publishing API, Professional (Business or Creator) accounts only, 50 API posts per account per 24 hours (one Meta page says 100)                                                     | Advanced Access needs Meta App Review and Business Verification                                                                                                                                             | Fully automatic after review |
| TikTok            | Direct Post or Upload to the creator's TikTok inbox as a draft. Guidelines require express user consent, a preview, editable caption and privacy chosen by the user before posting, so silent automatic posting does not comply | Unaudited clients post private only and to at most 5 users a day; the audit lifts this                                                                                                                      | One tap posting after audit  |

Consequence: "auto post" means fully automatic for Discord, YouTube and Instagram, and "ready to post with one tap" for TikTok. All four ship together; TikTok and Instagram reviews need the finished integration, so they decide the merge date.

## User stories

### US1: Pick the best clips after every stream

- Trigger: `stream.offline` EventSub (app access token, no extra user scope), `stream.online` records the start. Fallback: the stream library sync treats a newly seen archive broadcast as an ended stream.
- Collection: after a settle window (about 15 minutes, clips keep arriving) refresh the crawler and take the clips linked to the broadcast.
- Ranking: start from `groupStreamMoments`; score each moment by views, number of clips in the moment (several viewers clipping the same moment is the strongest signal), distinct clippers and duration fit (15 to 60 seconds preferred). Each moment becomes one candidate with its best clip, crediting all clippers.
- Safety filters before anything is posted: minimum views and clips per moment, blocked words, blocked categories and blocked clippers (reusing the existing overlay filter fields where possible), a per destination maximum per stream, and an option to skip clips from music categories because of Content ID claims on YouTube and muted audio on other platforms.
- The candidates show as "Best moments" at the top of the existing stream detail page and as a dashboard home card.

### US2: Ready to post rendering with a credit that survives cropping

- Uses the export pipeline and the creator's saved mobile layout, or a default facecam over gameplay preset (layout for streamers without a facecam is an open question).
- Credit: `twitch.tv/<login>` inside the central safe area, not in a corner reposters crop; styled with the account brand styling.
- Free: Clipify mark next to the credit. Pro: Clipify mark optional, as with existing export branding.
- Title and description from the clip title plus a template (for example "{clip title} | twitch.tv/{login}") and default hashtags, editable per destination.
- Render only clips that will actually be posted or opened.

### US3: Discord bot

- A Clipify Discord application with a bot. The streamer adds it to their server through Discord's OAuth install flow and picks a channel.
- Posts: a message per posted clip with the vertical or original video (uploaded file or Twitch clip link, decided by file size limits) plus the clipper credit, and optionally a "Watch more" link to the Creator Page.
- Modes: after every stream (top N) or a weekly best of. Fully automatic.
- Free can use it (it spreads the Creator Page link); Pro adds the weekly digest, custom message templates and multiple channels.

### US4: YouTube Shorts

- Reuses the Google connection and `youtube.force-ssl`; if the creator already connected YouTube for the Runner, no new consent is needed.
- Upload vertical render under 60 seconds (or up to the current Shorts limit) via `videos.insert` with title, description and `#Shorts`.
- Privacy per automation: public, unlisted or scheduled (spread uploads, for example one per day, instead of dumping a whole stream at once).
- Fully automatic or "approve first" (default for the first week so the streamer builds trust, then a prompt to switch to automatic).
- Track quota usage per day and queue uploads past the limit; request a quota extension before it becomes a bottleneck.

### US5: TikTok and Instagram

- Both platforms review a working integration: TikTok's audit and Meta's App Review ask for a screencast of the real posting flow. Build both integrations against sandbox and test accounts (TikTok unaudited mode with private posts, Meta Standard Access with app role accounts), then submit the reviews. Meta Business Verification can start immediately, since it does not depend on the app.
- TikTok: after each stream, Clipify sends a notification ("3 clips ready for TikTok"). One tap opens a preview with editable caption and privacy, then Direct Post. Alternative: send the clips to the TikTok inbox as drafts, finished in the TikTok app. Never post silently.
- Instagram: fully automatic Reels for Professional accounts after App Review; personal accounts get the download and phone handoff instead.
- Download, copy caption and phone handoff (QR or link) stay available for personal Instagram accounts and for anyone who does not connect TikTok.

### US6: Suggested moments, never automatic clips (later, experiment)

Chat activity alone does not tell a good moment from spam (emote walls, copypastas, command floods, raid greetings, hype trains, gift subs, bot or hate raids), and every created clip is public on the channel. So Clipify only suggests moments after the stream, with a VOD preview; the streamer creates a clip with one tap through "Create Clip From VOD". Detection counts distinct chatters, not messages, and excludes known non moments. Ship only if streamers approve at least about 1 in 4 suggestions. Details stay as drafted earlier: required scope for Create Clip From VOD is unconfirmed; chat for every opted in creator increases webhook volume.

### US7: Clipper credit (small)

Each post names who clipped it ("clipped by @name") where the platform allows. This reuses `creator_name` and serves the moderate demand for crediting clippers.

## Plan placement

- Free: one destination (Discord or YouTube), top 1 clip per stream, Clipify mark on the video. Enough to see it work and to spread the brand.
- Pro: all destinations, up to the per destination maximum, no Clipify mark, scheduling, weekly digest, custom templates.
- Pricing: at 2 EUR a month autoposting is far below competitors (15 to 40 USD). Whether autoposting justifies a separate higher tier is decided after launch data.
- Paywalls open the existing upgrade modal (11 of 16 checkout starts came from it).

## UX outline

- Automations page: one card per automation with on or off, trigger, selection rules, destinations, last runs and errors. Connect buttons for Discord, YouTube, TikTok and Instagram sit next to the destination that needs them, with the missing prerequisite explained inline.
- Stream detail page: "Best moments" section showing what was or will be posted, per destination status (queued, posted with link, failed with retry, skipped by filter), and a per clip "Don't post" action.
- First run: approve first by default; after a few successful approvals, offer to switch to automatic.
- Use `DashboardEditorLayout`, HeroUI and HeroUI Pro components, `LocalizedDate`, both themes, desktop and mobile, as AGENTS.md requires.

## Data model sketch

Schema changes go into `src/db/schema.ts` only; migrations are generated by the workflow after merge (AGENTS.md).

- Do not reuse `stream_sessions` (Runner). Key runs by the Twitch broadcast (video id).
- Automation: creator, type, enabled, selection settings, revision.
- Automation destination: automation, provider (discord, youtube, tiktok, instagram), connection reference, mode (automatic, approve first, draft), settings (channel, privacy, schedule, templates).
- Automation run: automation, trigger, Twitch stream id, video id, timestamps, status, error.
- Post: run, clip id, destination, status (candidate, approved, queued, rendering, posted, failed, skipped), external id and URL, error, attempts.
- Provider connections: Discord guild and channel through the bot install; YouTube reuses the existing Google account rows; TikTok and Instagram get new Better Auth providers with encrypted tokens like the existing connections.

## Analytics

`autopost_candidate_ready`, `autopost_approved`, `autopost_posted` (destination), `autopost_failed` (destination, reason), `autopost_deleted_by_user`, `automation_enabled` (destinations), paywall_impression with feature `autopost`. Every event carries `access_source`.

## Risks

- Posting something embarrassing or copyrighted on the streamer's accounts. Mitigation: safety filters, approve first default, per clip "Don't post", music category skip, easy pause.
- Platform approvals (TikTok audit, Meta review and business verification) take weeks and can be refused, and they can only be requested once the integrations work. Since everything ships in one release, the merge date depends on the slower review. If one is refused, remove that destination from the branch before merging rather than hiding it.
- YouTube quota. Queue and spread uploads, request an extension early.
- Twitch keeps expanding native distribution (Recaps Spotlight). Mitigation: streamer choice, all creators not only Partners, credit, multiple destinations.
- Small channels with few clips. Weekly mode and the later suggested moments cover this.
- Rendering and storage cost. Render only what is posted; delete rendered files after posting.

## Release plan

Everything ships in one release and one merge: Discord, YouTube Shorts, TikTok and Instagram, the Automations page, ranking, filters and rendering. No feature flags or new environment switches; nothing is merged to `master` until every destination in it is approved.

1. Start Meta Business Verification right away (independent of code).
2. Build the shared core (trigger, ranking, filters, rendering, Automations page, post queue) and all four destinations on one feature branch.
3. Test on the branch's preview deployment. The platforms restrict unapproved apps on their own: TikTok's unaudited mode posts privately and for at most 5 users, Meta's Standard Access only works for accounts with a role on the app, and Discord and YouTube work with internal test accounts. No gating code is needed.
4. Record the screencasts on the preview and submit TikTok's Content Posting audit and Meta's App Review.
5. Merge and launch once both reviews pass. If a review is refused, remove that destination from the branch and merge the rest.

The suggested moments experiment (US6) is not part of this release.

## Open questions

0. OAuth on previews: previews sign in through the production OAuth proxy, and production must already register a provider ID before a preview can use it (`docs/google-connections.md`). TikTok and Instagram connections therefore need their provider registration on `master` before preview testing. That is a small, inert merge (provider config and callback route, no UI), not a feature flag. Discord's bot install and YouTube (existing `google` provider) are not affected.
1. Discord: upload rendered video files (size limits per server boost level) or post Twitch clip links with an embed?
2. Business Verification for Meta needs a registered business; is one available?
3. Settle window after `stream.offline`: measure how long clips keep arriving.
4. Default layout for streamers without a facecam.
5. Scope and beta status of Create Clip From VOD (only for US6).

## Sources

- Twitch API reference and changelog: https://dev.twitch.tv/docs/api/reference/ , https://dev.twitch.tv/docs/change-log/
- Clip From VOD announcement: https://discuss.dev.twitch.com/t/introducing-clip-api-improvements-and-clip-from-vod-in-open-beta/64492
- YouTube quota: https://developers.google.com/youtube/v3/determine_quota_cost
- TikTok Content Posting API and guidelines: https://developers.tiktok.com/docs/en/content-posting-api-overview , https://developers.tiktok.com/doc/content-posting-api-reference-direct-post , https://developers.tiktok.com/doc/content-sharing-guidelines
- Instagram Content Publishing and App Review: https://developers.facebook.com/docs/instagram-platform/content-publishing/ , https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit , https://developers.facebook.com/docs/instagram-platform/app-review
- Twitch UserVoice clips forum: https://twitch.uservoice.com/forums/923368-video-features/category/367807-clips?sort=votes
- TwitchCon 2025 and 2026 announcements: https://blog.twitch.tv/2025/10/17/ten-years-of-twitchcon-here-s-what-we-announced-in-san-diego , https://www.invenglobal.com/articles/28680/twitch-plans-five-minute-clips-and-hosting-return-at-twitchcon-san-diego-2026
