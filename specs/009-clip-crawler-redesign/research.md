# Research: Clip crawler redesign

Collected 2026-11-30 from production data (read-only), Umami, Grafana and web research. Counts are point-in-time.

## Production measurements

| Measure                                               | Value                                                         |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| Creators with cached clips                            | 155 (122,479 clips; largest 12,501)                           |
| 30-day backfill windows that are empty                | 71% (4,454 of 15,247 hold clips)                              |
| Max clips in any 30 days / day / hour for one creator | 817 / 128 / 47                                                |
| Creators by cached clips                              | 0: 54, 1–99: 42, 100–999: 76, 1000+: 26                       |
| Average backfill passes by size                       | 0: 8, 1–99: 11, 100–999: 5, 1000+: 3                          |
| Recent scans per day                                  | ~33,700 (backfill ~250)                                       |
| Recent scans per creator per day                      | used < 24 h: 444, < 30 d: 288, > 30 d: 99, never used: 92     |
| Time since last recent scan                           | used < 24 h: < 1 min; others: ≤ 15 min                        |
| Scheduler run                                         | ≤ 50 jobs, 4 workers; recent runs process 41–49 jobs in 5–9 s |
| Live creators at sampling                             | 5 of 199                                                      |

Clip timing (last 90 days, clips matched to a stream): 84% during the stream, 8% within 1 hour after, 4% within 24 hours, 3% later.

New-account first clips after the 2026-11-16 fix: 13–60 s for most; 10–17 min for small, old channels (sparse windows). Before the fix, crawl jobs were created 4–7 days after signup.

Overlay sources (played in the last 14 days, 54 overlays): All 26, Featured 12, Playlist 7, 365 days 6, 90 days 2, 30 days 1, 7 days 0. Median creator: 0 clips in the last 7 days, 4–6 in 30 days. 14 of 51 Featured overlays belong to channels without featured clips.

## Twitch API (documented)

- Get Clips by `broadcaster_id` sorts by view count only; `first` ≤ 100; pagination stops at ~1,000 results per query; vary `started_at`/`ended_at` to get more. Times truncate to the minute; `ended_at` defaults to start + 7 days.
- `id` lookup takes up to 100 IDs and drops unknown or deleted IDs silently.
- No EventSub topic for clip creation. `stream.online`/`stream.offline` exist; cost 0 for creators who authorised the app; webhooks and conduits scale to thousands of broadcasters.
- Rate limits are a token bucket per client ID per user per minute (community: 800 points/min); read Ratelimit-* headers.

## Twitch API (community-reported)

- Listings omit clips non-deterministically, even in 10-minute windows (twitchdev/issues #48, #80, reports through 2025). Missing clips skew to low view counts. Repeating and unioning passes recovers them; narrowing alone is not reliable.
- Pages can be short or contain duplicates; dedupe by ID.
- The clipsweep tool splits windows at ~950 results and flags saturated minimum windows.
- Unofficial GraphQL supports LAST_DAY/WEEK/MONTH periods but only view-based sorting, and carries ToS and stability risk.

## Scheduler practice

- Postgres queues with SKIP LOCKED handle thousands of jobs per second (graphile-worker, Oban figures); the realistic failure mode is MVCC bloat from long transactions. Lease and commit before network work, partial index on runnable rows, batch claims, tuned autovacuum.
- Strict priority starves; use per-class reserved concurrency with borrowing and earliest-due ordering inside classes.
- Slice long work with checkpoints (Shopify job-iteration, Sidekiq Iterable).
- Alert on oldest-overdue age and schedule lag per class, not queue depth.
- Adaptive revisit: activity tier first, multiplicative backoff on "nothing new", jitter.

## Current-code constraints

Key points a redesign must respect:

- Overlay playback (`getTwitchClipBatch` → `syncOwnerClipCache` without options) can run a blocking scan of up to 200 pages per creator per minute; its non-durable backfill accepts partial dense windows.
- All overlay filters run in memory after loading every clip for a creator; no attribute indexes on `twitchCache`.
- Completion state `clip-sync:<id>.backfillComplete` is read by settings, overlay editor coverage, creator library, MCP status/search/discovery and health metrics.
- Unavailable-clip handling is playback-driven; crawler upserts clear `unavailable`; readers disagree on excluding unavailable clips; the 6 h interval is defined in three places.
