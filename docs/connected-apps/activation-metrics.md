# Activation metrics by signup source

Sign-ups now record where they came from, so web visitors and AI app installs can
be measured separately.

## Where the source is recorded

- `creator_created` and `trial_granted` audit events (and their Umami events) carry
  `signupSource`: `web` or `connected_app`. Connected-app sign-ups also carry
  `signupClient`: `chatgpt`, `claude` or `other`. The source comes from the signed
  OAuth authorization request that was active when the Twitch sign-in finished, not
  from anything the browser reports.
- `first_playback` carries the same two properties, copied from the creator's
  `creator_created` row (`unknown` for creators who signed up before this change).
- Conversion health exports three new fields beside the existing totals:
  `conversion_connectedAppSignups30d`, `conversion_connectedAppMature7dCreators` and
  `conversion_connectedAppActivatedWithin7d`. The web segment is the existing total
  minus these. The Grafana overview (v8) shows them in the "AI app sign-ups and
  first-week activation" panel next to the all-sign-up activation panel.

## What should move

### AI app sign-ups (`signupSource = connected_app`)

Primary: week-one activation, `connectedAppActivatedWithin7d /
connectedAppMature7dCreators`. The new MCP guidance leads from `list_creators` and
`get_capabilities` to `create_overlay` and `get_overlay_link` with OBS steps, so a
streamer who connects through ChatGPT or Claude should reach a playing overlay
without opening the dashboard.

Supporting signals:

- `mcp_tool_result` counts for `create_overlay` and `get_overlay_link` per new
  connected-app creator should rise.
- Connected-app sign-up volume may fall slightly. The consent page, the AI-app login
  page and the server description now say Clipify is for Twitch streamers, so people
  looking for a general video tool should leave before creating an account. A drop
  here together with higher activation is the intended outcome, not a regression.
- Split by `signupClient` to compare ChatGPT and Claude after the listing texts are
  updated.

### Web sign-ups (`signupSource = web`)

Primary: week-one activation for the web segment (total minus connected app),
which should stay level or improve.

Supporting signals:

- `guide_paused` now carries `reason` (`consent_banner`, `consent_preferences`,
  `interaction`, `escape`, `closed`, `control_unavailable`). Pauses at `overlay.name`
  with reason `consent_banner` are the privacy banner, which the guide spec requires
  to take priority; the guide now tells the user to finish their privacy choice and
  continue.
- `setup_failed` with `reason = progress_save_failed` now carries `cause`
  (`network` or `rejected`) and should become rarer: an interrupted save is retried
  once automatically.

## Suggested Umami funnels

1. AI app activation: `creator_created` (signupSource = connected_app) →
   `mcp_tool_result` (tool = create_overlay, outcome = success) →
   `mcp_tool_result` (tool = get_overlay_link) → `first_playback`, within 7 days.
2. Web activation: `creator_created` (signupSource = web) → `first_playback`,
   within 7 days, with `guide_paused` and `setup_failed` broken down by reason.
