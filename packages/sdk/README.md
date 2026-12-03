# Clipify SDK

A server-side client for explicitly provisioned Clipify connected applications.
It has no runtime dependencies and imports no Clipify database or application code.
Supports cached clip search, Twitch category search, clip lookup and short-lived
playback URLs. Every request requires a creator-scoped application grant.

```ts
import { createClipifyClient } from "@clipify/sdk";
const clipify = createClipifyClient({ baseUrl, clientId, clientSecret });
const clips = await clipify.clips.search({ creatorId, filters: { title: "Minecraft" } });
const categories = await clipify.categories.search({ creatorId, query: "Minecraft" });
```

Supply credentials only in your backend. Never ship them to a browser or print
configuration objects. The client obtains a short-lived machine token, uses the
creator-scoped operation gateway, preserves typed failures, and bounds each search
(including token exchange) to ten seconds by default. It does not retry a denied
operation. After a 401, the next call obtains a new token.

`allowInsecureHttp: true` is only for literal private IP addresses or loopback in a
trusted test network. DNS hostnames, including Docker service names, require HTTPS.
Responses are bounded to 4 MiB.

Build and package from the repository root:

```sh
bun packages/sdk/prepare-awards.mjs
bun install --cwd examples/babbler-awards --frozen-lockfile
```

Consumers install a pinned package tarball or registry release. Application code
uses `@clipify/sdk`, never source-file paths into the Clipify repository.

## Resolve and play a clip

Applications must be granted `resolve_clip` and `get_clip_playback` separately
from search. Every request stays restricted to its granted creator.

```ts
const { clip } = await client.clips.resolve({ creatorId, reference: clipUrl });
const { playbackUrl } = await client.clips.playback({ creatorId, clipId: clip.id });
```

Playback URLs expire. A public application must authorize access to its own event
or resource before requesting playback, then proxy the media through its backend.
Keep SDK credentials server-side. Application credentials do not sign people in;
use a separately registered authorization-code/PKCE identity client for login.

Category discovery is covered by the existing `search_clips` grant. It returns
only Twitch category IDs, names and validated public Twitch artwork URLs; it does
not expose another creator resource or require Twitch credentials in the client.

## Team access for signed-in people

A connected application never keeps its own team list. After someone signs in
through the application's identity client, ask Clipify which permissions they
hold for the granted creator, using the `sub` of their Clipify identity:

```ts
const access = await client.access.check({ creatorId, subject: identity.sub });
// access.accessPath: "owner" | "direct" | "admin" | null
// access.permissions: e.g. ["creator:read", "gallery:update", ...]
```

The answer uses the creator's own Clipify team: the owner holds every
permission, team members hold their role's permissions while the creator
has Pro, and Clipify admins ("admin") hold every permission for every creator.
Map each feature of the application to the Clipify permission that
best matches it, and check again regularly so that removing someone in Clipify
takes effect. Clipify answers only for people who signed in to this
application; anyone else is refused with `SUBJECT_NOT_SIGNED_IN`. No separate
grant is needed.
