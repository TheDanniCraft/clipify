# Clip Autopost

After a stream ends, Clipify picks the best clips of that stream and posts them to Discord, YouTube Shorts, TikTok and Instagram Reels. Spec: `specs/010-clip-autopost/spec.md`.

## Flow

1. The shared live poll (`src/server/clip-crawler/live-signals.ts`) reports ended streams. `enqueueAutopostRuns` creates one `autopost_runs` row per stream for creators with the automation enabled, due 35 minutes later so the crawler's post-stream rescans have run. A stream that drops and returns within an hour extends its waiting run, and a due run waits while the creator is live, so an interruption never posts mid-stream.
2. `processAutopostRuns` ranks the stream's cached clips (`rankAutopostCandidates`), applies the filters and plan limits and creates `autopost_posts`: `queued` for automatic destinations, `awaiting_approval` otherwise.
3. `processAutopostPosts` downloads each clip through the Twitch clip download API, renders it with the creator's layout (`renderAutopostClip`) and publishes it. Videos are vertical; Discord uses landscape unless the creator picks vertical, and each format takes the matching version of the layout. Clipify renders one queued clip at a time, a [render worker](#render-worker) as many as it has places; Pro posts overtake Free posts that became due up to an hour earlier. TikTok and Instagram process uploads asynchronously; those posts stay `processing` and are polled every minute. Discord videos are encoded to 20 MB; every message carries a nonce derived from its post, which Discord recognises for a few minutes when a request is repeated.

Both steps run in `startAutopostScheduler` every 30 seconds. Free plans post one clip per stream to their first destination with the Clipify mark. Videos have 30 fps on Free and 60 fps on Pro; a clip recorded with 30 fps stays at 30.

## Render worker

Clipify renders every video itself. A render worker takes that over on another machine: a small container with ffmpeg (`packages/worker`) that asks Clipify for clips over HTTPS, renders them and sends the videos back. It needs no open port and gets no access to the database or to the platforms; publishing stays with Clipify.

1. Set `RENDER_WORKER_TOKEN` in Clipify to a long random value, for example from `openssl rand -hex 32`, and deploy it. Without this variable no worker can connect.
2. Run `ghcr.io/thedannicraft/clipify-worker:latest` on the other machine with these variables. It needs no domain, port or volume.

| Variable              | Value                                                                            |
| --------------------- | -------------------------------------------------------------------------------- |
| `CLIPIFY_URL`         | Address of Clipify, for example `https://clipify.us`                             |
| `RENDER_WORKER_TOKEN` | The same value as in Clipify                                                     |
| `WORKER_CONCURRENCY`  | Clips rendered at the same time, 1 to 32, default 2. Plan two CPU cores for each |
| `WORKER_NAME`         | Optional name, default is the host name                                          |

The worker shares the CPU cores of its container between the clips that are running: on eight cores a single clip gets four encoder threads, two clips get two each and four clips one each. Clipify itself always renders with one, so its pages stay fast.

Several workers can run at once. When none is connected, or one does not take a clip within 10 seconds, stops answering for a minute or reports an error, Clipify renders the clip itself. A stopped worker finishes its running clips, so give the container a stop timeout of about two minutes.

The list of clips to render lives in the memory of the Clipify process (`src/server/render-worker/broker.ts`), which fits the single app container. With several app containers a worker only serves the one its requests reach.

Every release tags the image; it is only built again when the code of the worker changed (`.github/workflows/worker.yml`). Update the worker after Clipify when that happened. A worker that does not understand a job loses it, and Clipify renders the clip.

## Post templates

Every platform has its own page (`/dashboard/automations/<provider>`) and its own template in `autopost_automations.settings.templates`: title, caption and hashtags with the placeholders `{title}`, `{clipper}`, `{channel}`, `{views}` and `{link}`. Discord adds an accent color, the button text and an optional role ping. In the caption, typing `@` offers the roles of the server (HeroUI's `RichTextEditor.SuggestionMenu`); a role is stored the way Discord writes it, `<@&id>`. Roles are notified once per stream, with the best clip, and only those that everyone may mention. A mention inside a clip title stays text, because viewers write those. The text and the Discord style are stored with each post when it is created, so later template changes affect the next stream only.

## Configuration

| Destination | Environment                                                                                                                                                   | Redirect URI to register                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Discord     | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`                                                                                             | `https://clipify.us/api/auth/callback/discord`   |
| YouTube     | existing `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` (Runner connection, `youtube.force-ssl`)                                                                | existing Runner callback                         |
| TikTok      | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`; scopes `user.info.basic`, `video.publish`                                                                        | `https://clipify.us/api/auth/callback/tiktok`    |
| Instagram   | `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` (Instagram API with Instagram Login); permissions `instagram_business_basic`, `instagram_business_content_publish` | `https://clipify.us/api/auth/callback/instagram` |

A destination whose variables are missing is listed as "Coming soon" and cannot be opened. In production (`APP_ENV=production`) only Clipify admins can use TikTok and Instagram until their reviews are done; remove the platform from `awaitingApproval` in `src/auth/autopost-providers.ts` then. Production still needs both credentials, because it answers the callbacks of previews.

Better Auth links these accounts, the same way it does for Twitch and Google: it owns the callback, the state, the encrypted tokens and the preview proxy (`src/auth/autopost-providers.ts`). They are link-only, so nobody can sign in with them, and only a connection started on the Automations page is accepted (for Discord also one from the settings, see `/connect` below). Register just the production redirect URIs above (Discord: see below), plus `http://localhost:3000/api/auth/callback/{provider}` for local development. TikTok is the exception: it rejects localhost for web apps, so its connection cannot be tested on `localhost`. Production and `staging` need the same provider credentials and `OAUTH_PROXY_SECRET`, and production must run this code before preview connections work.

## Discord app

- Installation: enable both Guild Install (scopes `bot`, `applications.commands`) and User Install (scope `applications.commands`). The Automations page offers the server install for posting and a link for the user install.
- Interactions Endpoint URL: leave it empty. The server keeps a discord.js connection open (`discord-gateway.ts`), which shows the bot as online and delivers the commands. No privileged intents are needed.
- Production has its own Discord app. Development and previews share a second one ("Clipify Test"), so a preview can never answer in place of production and new commands can still be tried there. Production cannot finish a connection of the test app, so Discord returns to the preview directly: register `http://localhost:3000/api/auth/callback/discord` there, and `https://beta-<PR>.clipify.cloud.thedannicraft.de/api/auth/callback/discord` for a preview on which somebody connects a server. The production app only needs its `https://clipify.us` address.
- Previews share the test bot, so only one of them answers. To choose it, right click the test bot, then Apps, "Set preview", and enter the pull request number (Manage Server; `local` for a development server). Discord then shows the commands of that preview. The choice is kept in the name of that menu entry (`discord-preview.ts`) and stays until somebody chooses another one, also when its preview is gone. Previews from before this entry answer regardless; stop them or update their branch.
- Commands are published from `src/server/autopost/discord-commands.ts` whenever a server with background jobs starts. Every answer is only visible to the person who asked, except the poll of `/vote` and clips somebody shares with the button under `/clips` and `/random`.
  - A streamer can be looked up when their creator page appears in Clipify Discovery, when they have autopost turned on, or in a server they connected. Unlisted and turned off pages stay hidden otherwise.
  - `/clips` shows the most viewed clips. Unless a period is chosen, a week without clips falls back to the last 30 days and then to all clips. `/random` shows one clip as a link that Discord can play, with a button for another one, `/vote` starts a Discord poll.
  - `/follow` (Manage Server) works in any server with the bot, without a Clipify account, for up to 10 public creators. It posts the best three clips 35 minutes after a stream and, if chosen, a message when a stream starts. The shared live poll queues both (`discord-follows.ts`). A follow is removed when its channel is deleted or Discord refuses ten posts in a row, and pauses while the creator's page is hidden.
  - Right-clicking a person (Apps) offers "Show clips" and "Random clip" of whoever connected this server, or of the streamer with the same name. Right-clicking a message offers "More clips from this streamer", which follows its Twitch link, and "Play on stream".
  - "Play on stream" (Manage Server) does the same as `!play` in the Twitch chat, including the Pro requirement, and only for clips of a creator who connected this server.
  - `/connect` links a person's Discord account to their Clipify login. The link is always started on the website (Settings, Connections) and confirmed by Discord's own sign-in with the scope `identify`; a link or code sent in a chat would let a stranger trick a creator into linking the wrong account. It is an `account` row with the provider `discord` and the plain Discord user ID, without tokens. Server connections use `<server>-<user>` and are separate.
  - `/overlay`, `/posts`, `/stats` and "Save to playlist" act as the linked person (`discord-creator-tools.ts`, `discord-approvals.ts`). Every command and every button press checks the current permissions again, with the same rules as the website, including Pro. Agency access and anything that needs a recent sign-in stay on the website.
  - When clips of a stream wait for approval, linked team members who may approve them get one direct message. `discord_approval_notices` makes sure of that when two servers run during a deployment. TikTok posts are only linked, because TikTok requires its own form. `/connect` turns these messages off and on.
  - Server admins can give a restricted command to other roles in Discord under Server Settings, Integrations.
- Posts and command replies use Components V2. A user install cannot post into channels on its own; automatic posting needs the server install.

## Platform approval

- Discord: an unverified bot can join up to 100 servers. Apply for verification in the Developer Portal before that.
- YouTube: the Google project may upload 100 videos a day for all creators together, separate from the 10,000 units the Runner uses. The quota resets at midnight Pacific Time; until then further uploads wait without being rendered. More uploads need a compliance audit through the [Audit and Quota Extension Form](https://support.google.com/youtube/contact/yt_api_form).
- TikTok: until the Content Posting API audit passes, posts are private, at most 5 users can post per day, and the TikTok account itself must be set to private. Apps must not add a logo, brand name or promotional text, so TikTok videos never carry the Clipify mark, also on Free. Every post goes through the review dialog (preview, caption, visibility without a preset, interaction settings, commercial content disclosure, Music Usage Confirmation), as the Content Sharing Guidelines require.
- TikTok videos: in production TikTok downloads the finished video from `https://clipify.us/api/automations/videos/<token>` (`PULL_FROM_URL`), so `clipify.us` must be verified under "URL properties" in the TikTok developer portal. The address is random, works for about an hour at most and is removed as soon as TikTok has the video (`src/server/autopost/hosted-video.ts`). The file lives on the disk of the app container that rendered it; after a restart in between TikTok reports a failure and the creator can try again. Previews and local development upload the video instead, because their domains are not verified.
- Instagram videos: Instagram Login has no upload, so Instagram always downloads the video (`video_url`) from the same kind of address. It needs no verified domain, but the address must be public, so posting cannot be tested on `localhost`. A Reel only becomes visible with the second call (`media_publish`), which Clipify sends once Instagram has processed the video.
- Instagram app settings: enter `https://clipify.us/api/automations/instagram/removed` as both the deauthorize callback URL and the data deletion request URL. It checks Meta's signature with `INSTAGRAM_APP_SECRET` and deletes the account, its tokens, destinations and posts.
- Instagram: with Standard Access only accounts with a role on the Meta app can connect. Advanced Access needs App Review for both permissions and Business Verification.
