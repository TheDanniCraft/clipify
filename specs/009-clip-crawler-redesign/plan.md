# Implementation Plan: Clip crawler redesign

Branch: one per phase, cut from `origin/master` (`feature/clip-crawler-p1-onboarding`, `-p2-scheduler`, `-p3-verification`, `-p4-clip-table`). Spec: [spec.md](spec.md). Evidence: [research.md](research.md). Date: 2026-12-04.

## Summary

Keep the Postgres queue, the per-creator advisory lock, leases and the `twitchCache` storage until phase 4. Change what work is done and when: first fetch at signup, wide-then-split backfill, sliced durable checkpoints, live/activity-driven cadence instead of fixed 60 s / 15 min polling, reserved worker classes, verification passes and ID re-validation. Remove all inline Twitch Get Clips calls from user-facing paths. Each phase is a separately mergeable PR that leaves the system working.

## Re-investigation (2026-12-04)

Crawler code is unchanged on `origin/master` since the spec (last relevant commits predate 2026-11-30). Production, read-only:

| Measure                                                    | Value                                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Enabled creators                                           | 208 (27 signed up in the last 7 days)                                                                 |
| Creators with cached clips / clips                         | 166 / 128,331                                                                                         |
| Recent jobs due now / oldest overdue                       | 4 / 43 s, so the queue keeps up at today's size                                                       |
| Backfills complete                                         | 207 of 208                                                                                            |
| Full-history time for last week's signups with 3–283 clips | often 1.3–2.6 h (4,619–9,270 s); a few under 10 min                                                   |
| Jobs overdue since October/November                        | 25, all belonging to 13 disabled creators (claims skip them; harmless, but they never get cleaned up) |

New code findings that change the plan versus the spec:

1. Onboarding (`src/server/creator-onboarding.ts:83-92`) inserts both jobs through Drizzle and wakes no worker, so the first crawl waits for the next 60 s scheduler tick behind other due work. `refreshCreatorClips` already has a wake-after-commit pattern (`src/server/clip-cache.ts:55-103`) to reuse.
2. The unavailable mark is broken in two directions. Crawler upserts (`upsertClipsByOwner`, `twitch.ts:398-434`) drop `unavailable`, and the central reader (`clip-cache-read.ts:12`) shows an unavailable clip again once `lastValidatedAt` is older than 6 h. Five other readers filter inconsistently (always, never, or conditionally).
3. `fetchClipPage` (`twitch.ts:504-521`) returns no headers. Only 429s are handled; `Ratelimit-Remaining` is never read.
4. Inline Twitch paths are wider than the spec listed. Besides overlay playback (`getTwitchClipBatch` → `getTwitchClipsForOverlay` → `syncOwnerClipCache`), they include:
   - gallery (`gallery.ts:201`)
   - editor preview (`getTwitchClips`)
   - playlist import (`database.ts:743`)
   - "prefer current category" (`helix/streams`, `twitch.ts:1280-1291`)
   - per-clip lookups in queue, controller and commands
   - MCP batched validation (`clip-validation.ts`)

   Only Get Clips listing scans must leave playback paths. Single-ID lookups for specific clips are legitimate and stay.

5. The live snapshot (`community.ts`, every 60 s, app token, 120 s TTL) holds only `{id, status}`. Stream-end rescans need `started_at` and a remembered previous state; category preference needs `game_id`.
6. OBS-source presence is process-local (`overlaySubscribers.ts`), and there is no editor-open signal. The scheduler runs in every app process with no leader; SKIP LOCKED and leases make that safe.
7. Health has `oldestDueAgeSeconds` overall but no per-class lag, no 429 rate and no lag percentiles. Grafana reads flattened `crawler_*` fields that must keep their names.

## Technical context

TypeScript, Next.js (repo version: read `node_modules/next/dist/docs/` before touching routes/instrumentation), Bun, Drizzle, PostgreSQL. Twitch Helix with each creator's user token for clips and the app token for streams. Jest with PGlite for units, a disposable loopback Postgres for integration probes, Playwright BDD/ATDD. Scale target: 10,000 creators. No new runtime dependencies.

## Constitution check

- Test-first: each behavior below starts with a failing whole-file test.
- BDD/ATDD: the spec marks US1–US3 as required. The owning scenarios are a new `test/bdd/features/clip-crawler/*.feature` (crawler-observable behavior via the MCP/native owner with a controlled Twitch fake) and an ATDD step in `auth-engine-rewrite.feature` for "signup → preview shows clips".
- No production data or tokens in tests.
- The shadow comparison (SC-005) is an operator activity with explicit approval, not a test.
- Drizzle rules: phases 2 and 4 edit `src/db/schema.ts` only.
- Thresholds unchanged.

## Phase 1: Fast first clips and fast first history (no schema change)

Goal: SC-001. Small channels get full history in minutes, not hours.

| Change                                                                                                                                                                                                                                                       | Files                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Wake a worker after the onboarding transaction commits (reuse `refreshCreatorClips`'s post-commit `runClipCrawlerBatch({creatorId, maxJobs: 2})`); mark both onboarding rows `requested_at=now()` so they take the existing priority path                    | `creator-onboarding.ts`, caller of `initializeCreator`              |
| First fetch: when a recent job runs with no `clip-sync` state, fetch 1 undated page (top clips), then the last 30 days, then `is_featured=true` (1 page), then continue the normal recent scan. Never sets `backfillComplete`                                | `recent.ts` (new `crawlFirstFetch`), `twitch.ts:syncOwnerClipCache` |
| Wide-then-split backfill: start window 365 days (clamped to account age), split at ≥ 900 results while a cursor remains, grow ×4 after sparse windows, minimum 1 min durable, record saturated minimum windows in state (`backfillSaturated: [{start,end}]`) | `twitch.ts:runBackfillSync` (constants :932-960), `ClipSyncState`   |
| Seed-time budget: a creator whose backfill is not complete and who signed up < 24 h ago gets `requestBudget` 25 and reschedules immediately (`recentPending`-style 0–5 s) until complete                                                                     | `worker.ts:nextCrawlTime`, `processJob`                             |
| Raise `CLIP_CRAWL_CONCURRENCY` hard max from 4 to 32 (default stays 4 until the phase 2 rollout)                                                                                                                                                             | `worker.ts:14`                                                      |
| Featured fallback: `insertOverlay` uses `All` when the owner has no cached featured clips; the editor shows a one-line hint next to the source picker when Featured has 0 clips                                                                              | `resources/overlays.ts:38-50`, overlay editor source field          |
| Delete jobs of disabled creators (or skip them in health)                                                                                                                                                                                                    | `queue.ts` seed/cleanup, `health-counts.ts`                         |

Tests:

- unit `clip-crawl-recent.test.ts` (first fetch order, no completion)
- `twitch.sync.test.ts` (window split/grow table: sparse 10-year channel needs ≤ 15 requests; dense window splits to 1 min and records saturation)
- `clip-crawl-worker.test.ts` (seed budget, cadence)
- integration `creator-onboarding-trigger.test.ts` (signup wakes a worker; first clips are written without a scheduler tick)
- `resource-operations.test.ts` / `browser-creation-adapter.test.ts` (default type)
- BDD: new `clip-crawler/us1-onboarding.feature`
- ATDD: the signup preview step

Browser check: overlay editor source hint in light and dark themes, desktop and mobile.

Exit: last-week signups get full history p95 ≤ 10 min in production (re-run the query used above); no rise in 429s.

Implementation notes (2026-12-04, branch `feature/clip-crawler-p1-onboarding`):

- First fetch runs as the first slice of the history job (`src/server/clip-crawler/history.ts`): one undated top-clips page, then one featured page. A separate last-30-days request was dropped: the first history window already covers the year below the recent week, and the recent job covers the last 7 days.
- Window sizing targets about 500 clips per window (shrink to ¼ or grow to ×4 at most), splits once 9 pages arrive with a cursor still open, and records saturated one-minute windows instead of retrying them forever. `CLIP_BACKFILL_MAX_WINDOW_DAYS` (default 365) is the rollback lever.
- The inline playback backfill no longer touches history once the queued crawler has started it (`firstFetchAt` set), so the two paths cannot fight over window state.
- Sign-in wakes the crawler for that creator: history slice, recent week, then up to 20 more history slices while history stays due. Creators younger than 7 days get `CLIP_CRAWL_SEED_REQUEST_BUDGET` (25) per slice and stay due until history completes. Background wakes respect `DISABLE_BACKGROUND_JOBS`.
- `CLIP_CRAWL_CONCURRENCY` may be raised up to 32; the default stays 4.
- Disabled-creator job cleanup was dropped: health counts already exclude disabled creators and claims skip them.
- The editor shows "Your channel has no featured clips yet" with a "Use all clips" action for existing Featured overlays whose channel has cached clips but none featured.
- Native integration probes (`creator-onboarding-trigger.test.ts`, new `inventory-wake` mode) need the Linux harness and run in CI; the Windows workstation cannot run them.

## Phase 2: Scheduler classes, activity tiers, no inline scans (schema change moved to phase 3)

Goal: SC-002, SC-003, SC-006, and the base for SC-004.

Schema (edit `src/db/schema.ts` only; migration generated after merge, then an operator runs `db:push` on preview):

- `clip_crawl_jobs.kind` check widened to `recent|backfill|seed|verify|validate`. `recent` is the `fresh` class; `kind` stays in the PK, so there is one row per creator per class.
- New nullable columns: `checkpoint jsonb` (window bounds, cursor, phase, saturated windows), `tier varchar`, `last_result varchar`, `idle_streak int default 0`.
- New partial index `(kind, next_run_at) WHERE next_run_at IS NOT NULL AND lease_id IS NULL`.
- Settings keeps showing two rows: `seed`/`backfill`/`verify` map to "History", `recent`/`validate` to "New clips".

Work:

1. **Dispatcher.** Replace `runClipCrawlerBatch` with a continuous per-process loop:
   - per-class slots (env `CLIP_CRAWL_SLOTS=seed:2,recent:8,backfill:4,verify:2,validate:2`); idle slots may be borrowed, and `seed`/`recent` always get theirs back
   - batch claims (`LIMIT n` per class), earliest due first, one in-flight job per creator (`NOT EXISTS` a leased sibling)
   - remove the 50-per-run cap and the 60 s deadline; keep lease, heartbeat and fencing
   - the scheduler tick only seeds and supervises

   Files: `worker.ts`, `queue.ts`, `clipCacheScheduler.ts`.

2. **Slices.** Every job runs at most 25 requests or 30 s, saves its checkpoint, then completes with `next_run_at=now()` if work remains. Files: `twitch.ts:runBackfillSync`, `recent.ts`.
3. **Tiers and cadence** (`nextCrawlTime` → `src/server/clip-crawler/cadence.ts`, pure):
   - live: last 48 h window every 60–120 s
   - stream ended: +10 min and +30 min rescans
   - active (overlay used < 24 h, persisted OBS presence, signup < 7 d): 1–2 min
   - < 30 d: 15 min
   - dormant: ×2 per idle result up to 24 h
   - ±15% jitter on everything; any activity signal resets the backoff
4. **Signals.**
   - Extend the community snapshot entries with `startedAt` and `gameId` from the same `helix/streams` call (`community.ts:fetchLiveOwnerIds`).
   - On each snapshot refresh, diff online/offline against the previous snapshot and `UPDATE clip_crawl_jobs SET next_run_at=least(...)` for changed creators (live → due now; offline → schedule +10 min).
   - Persist OBS source activity by touching `overlays.last_used_at` (throttled) from the websocket `source_activity` handler, so it works across instances.
   - Editor open is `touchOverlay` from the editor page load (throttled).
5. **No inline scans.**
   - `getTwitchClipsForOverlay`, `getTwitchClips` (editor), gallery and `getPlaylistImportSourceClips` read the cache only and call `signalCrawlDemand(ownerId)`, which pulls the `recent` job forward if it is not due within 2 min.
   - Delete the legacy `syncOwnerClipCache` no-options path, `runIncrementalSync`, and the non-durable branch of `runBackfillSync`.
   - "Prefer current category" reads `gameId` from the snapshot.
   - Files: `twitch.ts`, `database.ts:743`, `gallery.ts`.
6. **Rate limits.** `fetchClipPage` returns `Ratelimit-Remaining`/`Reset`. When remaining is below 10% of the limit, the slice stops and the job is due at reset. A 429 defers only that creator and is counted. Decide user token versus app token here; recommendation: keep the user token, because per-user buckets scale with creators.
7. **Metrics.** For each class:
   - due, running, `oldestOverdueSeconds`
   - lag p50/p95 (from `now - next_run_at` at claim time, kept in a process ring buffer)
   - slot utilisation, saturated windows, `twitch429`

   Keep `crawler_dueRecent`, `crawler_dueBackfill`, `crawler_oldestDueAgeSeconds` and `crawler_oldestManualWaitSeconds` as aliases. Files: `health-counts.ts`, `instanceHealth.ts`. The Grafana dashboard is not modified (user instruction); new fields only appear in the health JSON.

Tests:

- unit `cadence.test.ts` (table-driven)
- `clip-crawl-worker.test.ts` (slot borrowing and reclaim, slices)
- `twitch.sync.test.ts` (checkpoint resume, rate-limit stop)
- `twitch.playback.test.ts` + `overlayPlayer.test.tsx` (playback makes zero Get Clips calls: SC-006)
- `instanceHealth.test.ts` (aliases)
- integration `clip-crawl-queue.test.ts` probe: a 500-signup burst plus 10,000 synthetic creators with a fake Twitch keeps recent `oldestOverdue` < 120 s (SC-004 load probe); crash mid-slice resumes from the checkpoint (EC-006); two processes, no duplicate in-flight job per creator (EC-005)
- BDD `us2-live-freshness.feature` (goes live → clip appears; stream end → rescans)
- workflow `clip-cache-tools.test.ts` (status and refresh contracts unchanged)

Rollout:

1. Deploy with `CLIP_CRAWL_SLOTS` total 18.
2. Watch per-class lag and 429s for 7 days.
3. Compare daily Twitch request count against the ~34k recent-scan baseline (SC-003).

Implementation notes (2026-12-04, branch `feature/clip-crawler-p2-scheduler`, stacked on phase 1):

- **No schema change in this phase.** Idle streak, checkpoints and live state live in `twitchCache` rows (`clip-sync:<id>` state and `crawl:live-state`), so the branch needs no migration or preview `db:push`. The `seed`/`verify`/`validate` classes, the `tier`/`idle_streak` columns and the partial index move to phase 3, where verification needs them.
- **Cadence** (`src/server/clip-crawler/cadence.ts`, pure): live 90 s; active (overlay activity or signup within 24 h) 10 min; overlay use within 30 days 15 min; dormant 30 min doubling per scan without a newer clip, up to 24 h; ±15% jitter. Post-stream rescans at +10 and +30 min. A stale live snapshot (> 5 min) caps every delay at 15 min, so a broken poll cannot strand a creator in long backoff. Deviations: active is 10 min rather than 1–2 min (this is what reaches the SC-003 request reduction), and only signups younger than 24 h count as active.
- **Live signals** (`live-signals.ts`): the community snapshot's existing 60 s `helix/streams` poll records who is live (with `gameId`) and which creators the poll actually checked. Going live makes the recent job due now; going offline schedules it at most 10 min out. A failed Twitch batch carries creators' previous status forward instead of marking them offline. "Prefer current category" reads `gameId` from this state and only asks Twitch while the snapshot is stale.
- **Dispatcher** (`worker.ts`): a continuous per-process loop with `CLIP_CRAWL_SLOTS` (default `recent:3,backfill:1`). Each slot claims its home class first and borrows the other when idle; idle slots sleep 5 s and wake early on a targeted wake. The scheduler tick now only seeds jobs and keeps the loop running. Deviation: total concurrency stays capped by `CLIP_CRAWL_CONCURRENCY` (default 4), not 18, because each running job holds one connection from the default 10-connection pool; raise both together. The per-claim "one in-flight job per creator" rule stays with the per-creator advisory lock (a second claim returns `busy` and retries in 5 s).
- **Slices**: every queued job stops after its request budget, 30 s, or when `Ratelimit-Remaining` falls below 10% of `Ratelimit-Limit`; a slice paused for the bucket is scheduled at `Ratelimit-Reset` and does not count as a failure. User tokens are kept (per-user buckets scale with creators).
- **No inline scans**: overlay playback, editor clip lists and playlist imports read the cache only and call `signalCrawlDemand`, which pulls the recent job forward when it is due more than 10 min out (throttled per creator per process to once a minute). The legacy no-options `syncOwnerClipCache` path, `runIncrementalSync` and `runBackfillSync` are deleted; `syncOwnerClipCache(ownerId, options)` is crawler-only. An active OBS source now touches `overlays.last_used_at` (throttled in SQL), so presence counts as activity on every instance.
- **Metrics**: `crawler.oldestOverdueRecentSeconds` and `crawler.oldestOverdueBackfillSeconds` join the existing counts (all previous field names unchanged). `scheduler.clipCache` adds `dispatcher` (slots, running, completed, borrowed) and per-class `classes` with claim-lag p50/p95 (last 200 claims), `twitch429` and `rateLimitPauses`. The Grafana dashboard is unchanged.
- Not yet done: the 10,000-creator load probe, crash-mid-slice and two-process integration probes, and BDD `us2-live-freshness.feature`; they need the Linux harness and are left for CI work on this branch.

## Phase 3: Verification passes and reliable deletion

Goal: US3.2/US3.3, US4, SC-005.

1. **`verify` class.** It re-walks history with window boundaries offset by a random fraction of the previous window, on a tiered schedule:
   - last 30 days: daily
   - last year: weekly
   - older: monthly

   Results are only upserted, never deleted. The checkpoint records the last full pass per tier. Saturated windows from backfill get retried here with jitter (EC-003). File: new `src/server/clip-crawler/verify.ts`.

2. **`validate` class.** Batched `helix/clips?id=` (100 IDs per call, extending `getTwitchClipLookup` to batch):
   - clips in active overlays or playlists: daily
   - other clips: weekly
   - confirmed missing: `unavailable:true` with `lastValidatedAt`

   Files: `twitch.ts`, new `validate.ts`.

3. **Unavailable semantics fix.**
   - `upsertClipsByOwner` preserves `unavailable`. A listing that returns an unavailable clip queues that ID for validation instead of clearing the flag (FR-017).
   - All readers exclude `unavailable:true` unconditionally: remove the 6 h expiry in `clip-cache-read.ts:12` and `getCachedClipByOwner`, add the filter to playlist import, mod-queue add and `getQueueClip`.
   - Clip export keeps returning the flag.
   - Define `CLIP_VALIDATION_STALE_MS` once.
4. **Shadow comparison (operator, approval required).** Run the phase-1 backfill into a scratch key prefix for the owner's own channel and compare against the existing complete cache. Report coverage. Other creators are included only after explicit approval.

Tests:

- unit `verify.test.ts` (offsets, tier scheduling, union-only)
- `validate.test.ts` (batching, confirm-then-clear)
- `creator-clips.test.ts` and `database.cache.test.ts` (every reader excludes unavailable; a re-listing does not resurrect)
- BDD `us3-history.feature` (an omitted clip appears after a later pass) and `us4-deletion.feature`

## Phase 4: Clip table and SQL filtering

Goal: FR-021.

- New `clips` table in `schema.ts`:
  - columns: `owner_id`, `clip_id` (PK `(owner_id, clip_id)`), `created_at`, `view_count`, `is_featured`, `game_id`, `duration`, `unavailable`, `last_seen_at`, `last_validated_at`, `data jsonb`, `broadcast jsonb`
  - indexes `(owner_id, created_at desc)`, `(owner_id, view_count desc)`, and partial `(owner_id) WHERE is_featured`
- Dual-write from `upsertClipsByOwner`, then a one-off backfill script from `twitchCache`, then switch readers in this order: overlay batch/playback, gallery, creator page, library, MCP search, health. Drop the `clip:` keys afterwards.
- `clip-sync:` state moves to `clip_crawl_jobs.checkpoint`, keeping a compatibility reader until all consumers migrate.
- Separate PR. Plan it in detail after phase 3 data shows the query shapes needed.

## Compatibility checklist (every phase)

`backfillComplete`/`backfillWindowEnd` readers keep working:

- `database.ts:631`
- `clip-cache.ts:18`
- `creator-library.ts:89`
- `clip-discovery.ts:47`
- `instanceHealth.ts:520`
- `getCreatorSyncProgress`

Also:

- MCP `get_clip_crawler_status` never contacts Twitch; `refresh_clips` only queues.
- The refresh cooldown is unchanged.
- The settings two-row schedule view is unchanged.
- Account export lists the jobs.

## Validation and gates

- Inner loop: `bun run test --runInBand --runTestsByPath <file> --coverage=false` with the `docs/local-testing.md` test environment (`MCP_TEST_DATABASE_URL`, job-owned `MCP_TEST_TEMPLATE_ID`, `MCP_PROBE_RUNTIME=node`, `JWT_SECRET`) on a disposable loopback Postgres.
- BDD: `bunx bddgen --config playwright.mcp.config.ts`, then `bunx playwright test --config playwright.mcp.config.ts --project=bdd-chromium <feature> --workers=1`.
- Browser journeys (phase 1 editor hint): `node scripts/run-browser-shard.mjs atdd-chromium 1/1`.
- Full coverage, lint, format, types and build run in CI before squash merge.
- Production checks after each deploy are read-only queries plus instance health; no Grafana changes.

## Risks

- Wide 365-day windows may omit more low-view clips per pass. Mitigation: verification in phase 3 and the shadow comparison before old constants are deleted. Phase 1 keeps the old constants behind `CLIP_BACKFILL_START_WINDOW_DAYS` for rollback.
- Higher concurrency against Postgres: claims stay short transactions, with the partial index from phase 2 and leases committed before network calls.
- Snapshot-driven pull-forward relies on the community scheduler running. If the snapshot is stale > 5 min, creators fall back to the active tier (EC-008).
