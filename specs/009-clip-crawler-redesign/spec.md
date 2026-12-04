# Feature Specification: Clip crawler redesign

Branch: `feature/clip-crawler-redesign` (not created yet). Status: draft for review. Input: rethink how Clipify discovers, refreshes and re-verifies Twitch clips so new creators see clips within seconds, fresh clips appear while streaming, history stays complete despite Twitch's lossy listing, and the crawler stays healthy at 1,000–10,000 creators. Evidence and research are in [research.md](research.md).

## Problem

- New small or old channels wait 10–17 minutes for first clips and up to 2.4 hours for full history, because backfill walks fixed 30-day windows (71% of them empty) with 5 requests per pass and 5-minute gaps for creators without an active overlay.
- The recent scan runs about 33,700 times a day, including about 10,000 for creators who never played an overlay, while overlay playback still runs a hidden, blocking Twitch scan of up to 200 pages per creator per minute.
- One scheduler run claims at most 50 jobs with at most 4 workers. Today's cadence exceeds that at roughly 400–450 creators.
- Twitch Get Clips sorts only by views, caps each query at about 1,000 results and non-deterministically omits clips (mostly low-view) even in small windows. No single pass is complete.
- Deleted clips are detected only when about to play; crawler upserts clear the unavailable mark.
- New overlays default to Featured, which is empty for channels without featured clips (14 of 51 Featured overlays).

## User Scenarios & Testing

### US1 — New creator sees clips immediately (P1)

BDD: Required. ATDD: Required. A creator signs up through Twitch or an AI connector. Within seconds the first clips exist so the overlay preview and tour preview step are usable. Full history follows in the background within minutes, without waiting behind other creators' work. A creator with no clips sees "Finding your clips…" while discovery runs and an explicit "no clips yet" state with guidance only once the first full pass found nothing.

Acceptance:

1. Given a new account with ≥1 clip, when onboarding completes, then the first clips are cached within 60 seconds (p95) of sign-in.
2. Given a burst of 50 simultaneous signups, when they are processed, then freshness for live creators keeps its target and each signup still gets first clips within 5 minutes.
3. Given a new account whose Featured set is empty, when the first overlay is created, then it uses All clips (or the user is told why Featured would be empty).

### US2 — Streaming creator sees today's clips during the stream (P1)

BDD: Required. ATDD: Required. A creator with a "last day" or "last 7 days" overlay goes live; a viewer clips a moment; the clip enters the overlay rotation within a few minutes, and is re-checked after the stream ends to catch late indexing.

Acceptance:

1. Given a live creator, when a clip is created, then it is cached within 5 minutes (p95) of Twitch first listing it.
2. Given a stream that just ended, when 10 and 30 minutes pass, then the stream period is rescanned.
3. Given a dormant creator who goes live or opens the editor/OBS source, then they switch to the live cadence within 2 minutes.

### US3 — Long-running channels have complete history (P1)

BDD: Required. ATDD: Required. A creator with 10+ years and 10,000+ clips gets clips beyond Twitch's 1,000 cap, and clips Twitch omitted on one pass are recovered by later passes.

Acceptance:

1. Given a window returning near the cap, when crawled, then it is split until each window is below the split threshold or reaches the minimum window, which is then marked saturated and retried.
2. Given a clip omitted by one pass, when later verification passes run, then it is added without manual action.
3. Given a clip absent from a listing, then it is never marked deleted from absence alone.

### US4 — Deleted clips disappear reliably (P2)

TDD: Required. BDD: Required. Cached clips are re-checked by ID in batches; confirmed-missing clips are marked unavailable consistently for every reader, and a later crawl listing does not silently clear that mark without a confirming lookup.

### US5 — The crawler scales without becoming the bottleneck (P2)

TDD: Required. ATDD: Required (load probe). Work is split into classes with reserved capacity, ordered by due time inside each class. Operators can see per-class lag in health metrics and Grafana.

### Edge cases

- EC-001: Revoked or expired Twitch token: creator is parked with a visible reason; no tight retry loop.
- EC-002: HTTP 429 or low Ratelimit-Remaining: that creator's work is deferred to Ratelimit-Reset; other creators continue.
- EC-003: Dense burst (raid, event) above the cap even in the minimum window: window marked saturated, retried with jitter, reported as possibly incomplete.
- EC-004: Duplicates and short pages across pagination: idempotent upsert by clip ID; short pages are not treated as end-of-data while a cursor exists.
- EC-005: Multiple app instances: no duplicate claims, per-creator serialisation preserved.
- EC-006: Process crash mid-slice: lease expiry resumes from the last checkpoint without losing or duplicating progress.
- EC-007: Creator disabled or deleted mid-crawl: work stops and no new rows are written.
- EC-008: Live-status source stale or unavailable: creators fall back to the active-tier cadence, not dormant.
- EC-009: Clip created during a stream that never appears in Get Clips: covered by post-stream and periodic verification; no infinite retry.
- EC-010: Twitch account created before 2016 clip launch: lower bound is the clip launch date.

## Requirements

### Discovery

- FR-001: Onboarding enqueues crawl work in its own transaction (existing guarantee kept) and wakes a worker after commit. The first fetch requests top clips without dates (1 page), then featured clips (1 page), before the first history window (which covers the year below the recent week). Its results are a preview seed only and never mark history complete.
- FR-002: History backfill uses adaptive windows: start wide (365 days, bounded by account age), split a window in half when its results reach the split threshold (900 of ~1,000) while a cursor remains, and size the next window from the observed density (about 500 clips per window). Minimum window 1 minute (Twitch truncates to minutes). Saturated minimum windows are recorded and retried later. Wide windows may omit more low-view clips than today's 30-day windows; FR-004 verification compensates, and SC-005 must confirm the trade-off before the old backfill is removed.
- FR-003: Work is sliced (default ≤ 25 requests or ≤ 30 s per slice) with a durable checkpoint (window bounds, cursor, phase) so long backfills yield between slices.
- FR-004: Verification passes re-walk history with shifted window boundaries on a tiered cadence: clips from the last 30 days daily, last year weekly, older monthly. Each pass unions results; absence never deletes.
- FR-005: Upserts are idempotent by clip ID, preserve `unavailable`, broadcast metadata and validation timestamps, and refresh view counts and featured state.

### Freshness

- FR-006: Live creators scan the last 48 hours every 1–2 minutes; after stream end, rescans at +10 and +30 minutes.
- FR-007: Creators with an editor open, OBS source connected, or overlay played in the last 24 hours, or signed up in the last 7 days, use a 1–2 minute cadence.
- FR-008: Creators active in the last 30 days use 15 minutes; dormant creators back off multiplicatively on "nothing new" up to 24 hours, reset by any activity signal. All intervals carry ±15% jitter.
- FR-009: Live status comes from the existing shared Twitch status snapshot, with EventSub `stream.online`/`stream.offline` (webhook or conduit) as an optional later accelerator.
- FR-010: Overlay playback, editor preview and playlist import no longer call Twitch inline. They read the cache and signal demand (raise the creator to the active tier). Category lookup for "prefer current category" uses the cached live snapshot.

### Scheduling

- FR-011: Work classes: `seed` (first fetch), `fresh`, `backfill`, `verify`, `validate`. Each class has reserved worker slots (initial, tunable split: seed 2, fresh 8, backfill 4, verify 2, validate 2 of 18) and may borrow idle slots; `fresh` and `seed` can always reclaim theirs.
- FR-012: Inside a class, claim by earliest due time with `FOR UPDATE SKIP LOCKED`, batch claims, lease and commit before any Twitch call; lease fencing and per-creator serialisation are kept. At most one in-flight task per creator.
- FR-013: Worker count is configurable beyond the current hard cap of 4; the per-run claim cap of 50 is removed in favour of continuous dispatch with per-class concurrency.
- FR-014: Per-creator Twitch budget follows the rate-limit headers of that creator's token; 429 defers only that creator.
- FR-015: Manual refresh keeps its cooldown and transactional enqueue semantics and maps to the `seed`/`fresh` priority path.

### Deletion and validation

- FR-016: Cached clips are re-validated by ID in batches of 100: clips in active overlays or playlists daily, others weekly. Confirmed-missing clips are marked unavailable; every reader excludes unavailable clips consistently.
- FR-017: A crawl listing may clear `unavailable` only after a confirming ID lookup.

### Product defaults

- FR-018: New overlays default to Featured only when the creator has featured clips; otherwise All clips.

### Compatibility

- FR-019: Keep existing contracts or migrate them in the same change: `clip-sync:<id>` completion fields (`backfillComplete`, `backfillWindowEnd`) consumed by settings, overlay editor coverage, creator library, MCP `get_clip_crawler_status`/`search_clips`/discovery, and health metrics; the two job kinds `recent`/`backfill` shown in settings (new classes map onto these two rows in the settings schedule view); MCP promises that status never contacts Twitch and refresh only queues work.
- FR-020: Health exposes per-class oldest-overdue age, schedule lag p50/p95, utilisation, saturated windows, and Twitch 429 rate; existing Grafana field names stay or are aliased.
- FR-021 (phase 4): Clips move from `twitchCache` text JSON into a dedicated clip table with indexed creator, created time, views, featured, category and unavailable state, so overlay filters run in SQL. Schema edits follow the Drizzle ownership rules (no generated migrations on the feature branch).

## Success criteria

- SC-001: New-account first clips p95 ≤ 60 s; full history for channels < 1,000 clips p95 ≤ 10 min.
- SC-002: Live creators' new clips cached p95 ≤ 5 min after Twitch lists them.
- SC-003: Total Twitch requests per day at today's population drop by ≥ 60% versus the current ~34,000 recent scans, measured over 7 days.
- SC-004: A load probe with 10,000 synthetic creators and a 500-signup burst keeps `fresh` class oldest-overdue under 2 minutes.
- SC-005: Shadow comparison on consenting creators: the new backfill finds ≥ 99.5% of the clips in today's complete caches, and verification passes recover clips missing from a single pass.
- SC-006: Overlay playback makes no Twitch Get Clips calls.

## Entities

Crawl schedule (creator, class, due time, lease, attempts, failures, tier); crawl checkpoint (phase, window bounds, cursor, saturated windows, last full pass per tier); cached clip (existing shape now, dedicated table in phase 4); creator activity tier (derived from live snapshot, overlay connections, recent playback, signup age).

## Delivery phases

1. Onboarding: first fetch (FR-001), adaptive first backfill on the seed class (FR-002/003), raised worker cap, Featured fallback (FR-018).
2. Scheduler and freshness: classes and reserved slots (FR-011–015), tiers and live-driven cadence (FR-006–009), remove inline Twitch calls (FR-010), metrics (FR-020).
3. Verification and deletion: tiered verification passes (FR-004), ID re-validation (FR-016/017).
4. Clip table and SQL filtering (FR-021).

Each phase is a separate PR with its own owning tests; compatibility (FR-019) is checked in every phase.

## Assumptions and open questions

- Twitch per-user rate limits are independent per creator token (documented wording; to confirm with Ratelimit-Remaining in phase 1).
- Shadow comparison (SC-005) calls Twitch with real creator tokens; it starts with the owner's own channel and needs explicit approval before including other creators.
- Unofficial Twitch GraphQL is out of scope (ToS and stability risk).
- Phase 2 likely changes `clip_crawl_jobs` (a class column and new primary key, or a new schedule table). That edits `src/db/schema.ts` only; migrations are generated after merge by the `Generate Migrations` workflow, and preview databases need an operator-run `db:push`.
- Crawling keeps using each creator's own user token. Using the app token for public clip data would decouple crawling from token expiry but share one rate-limit bucket; decide in phase 2.
- Clips from the last 30 days that one pass misses are found by the daily verification at the latest; older omitted clips can stay hidden for up to a week (last year) or a month (older). This is accepted as rare and low impact.
- EventSub subscriptions are optional and not required for phases 1–3.
