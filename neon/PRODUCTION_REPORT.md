# Syncbox production cutover

## Manual Firebase connectivity diagnostics, 2026-12-04

Hidden route: `#/diagnostics/firebase`. Open in a separate tab while listening.
The route is lazy-loaded; the normal Neon application does not issue Firebase
requests. Opening diagnostics itself makes no probe requests until the user
clicks Check. Optional five-minute checks run while this page remains open;
leaving aborts active probes and removes its interval. Browser background
throttling or computer sleep can delay the schedule.

Five direct browser GETs test the Firestore control read, original RTDB endpoint,
Auth/securetoken public API discovery, and App Check public JWKS. They omit
credentials, bypass cache, time out after eight seconds, discard response bodies,
and do not initialize Firebase SDKs, create users, issue tokens, write data,
change stored Owner sessions, or switch backends. Reports contain only
hostname/status/timing and may be copied for troubleshooting.

HTTP 401/403 means a response was received, not that authentication works.
Discovery/JWKS availability does not prove sign-in, token refresh, attestation,
reCAPTCHA, or RTDB WebSocket functionality. Fetch failure is labeled network or
CORS, not attributed to IT automatically. The artifact verifier allows Firebase
URLs only in the isolated lazy diagnostic chunk for Neon builds and continues
rejecting PostgreSQL URLs across every chunk.

Unit tests distinguish access responses, timeout, network/CORS, and cancellation.
Browser tests verify manual opt-in, five credential-free GETs, report copying,
and preservation of saved session storage.

Published release `b543d1b82b3715e58d3c57706bb501415dac29d3` passed
[deployment](https://github.com/hfakeeeeee/youtube-streaming/actions/runs/47164035340).
Official-site browser checks confirm manual opt-in, copied report classification,
automatic recheck using an advanced browser clock, stopping on navigation,
and preservation of the saved session. Normal playback still uses Neon.

## Realtime access-error fix, 2026-12-04

The previous browser UI mapped every subscription error to "removed from room",
including transient database/network errors. A controlled injected read failure
reproduced the reported screen on the published release. The corrected UI keeps
the room mounted during temporary failures; the server reconnects affected
streams with retryable close code 1013. Explicit access revocation and expired
sessions remain terminal. Losing a restricted optional subscription (such as a
listener attempting to read the bans list) no longer closes an authorized room
connection.

Membership changes previously reloaded base authorization documents for every
subscription on every socket. A broadcast now shares one consistent room read
and caches each requested log section across its listeners. There is no durable
authorization cache: each broadcast loads fresh room permissions.

Verification: injected transient errors and transport reconnect preserve Owner,
queue and chat in two browsers; actual SQL checks confirm consistent broadcast
reads and membership enforcement. Live API checks confirm denied optional
subscriptions keep the listener connected, while an actual ban closes the
socket with 4003 and subsequent reads fail with 403. Fixtures use generated
rooms only. The original provider/network error in the user's session was not
captured; database fan-out is a plausible load contributor, not a proven trace
of that particular failure.

Release `a4f2ee506316bbf3ed71abe63a59ca02c6d8ff50` deployed successfully in
[GitHub Actions](https://github.com/hfakeeeeee/youtube-streaming/actions/runs/47160977110).
The published official site passed the same injected-error/reconnect test with
two browsers, real metadata, queue/chat, Owner reload, and two live voice
connections. Generated test rooms/sessions were cleaned; existing user rooms
and Owner sessions were not edited.

Official site: https://hfakeeeeee.github.io/youtube-streaming/

The owner authorized deployment to the existing site and retention of current
Neon data. GitHub Pages now offers a manual backend selector, defaulting to
Neon. The Firebase build remains available. No paid plan or credentials were
added to the repository.

## Data and identity

The populated branch is `br-mute-bar-bi4p5vpb` in project
`weathered-sea-24652542`, renamed `production` and made the default branch.
Its existing endpoint and session storage key remain
unchanged, so the recovered Owner session on the same GitHub Pages origin
continues to work on the official site. Keep the browser profile and storage.

Immediately before deployment, both databases were backed up under ignored
`.migration/`. The fresh Firebase export has 15 rooms, 75 queue entries,
44 messages, 67 members, and 14 Owners. Its SHA-256 is
`7613bd83941b4b03f3fa36e916471c38183686123e9681e74868b54137b3f241`.
The Neon backup contains 57,009 document rows. Comparison against the initial
snapshot found only a member `joinedAt` change on either side and one additional
Neon diagnostic record; current Neon data is retained, including Owner recovery.

## Media and verification

Neon authenticates room membership and live voice publishers before calling a
private Cloudflare service entrypoint on the existing media Worker. Its encrypted
YouTube/SFU secrets remain in place. The original deployed public handlers,
including App Check and Teams routes, are preserved. The downloaded original
Worker and settings are backed up privately. YouTube search quota is shared
with the legacy media Worker.

Two isolated Chrome contexts passed create/join, queue with real YouTube metadata,
chat realtime, Owner restoration after reload, and two SFU voice connections.
No Firebase requests occurred. This uses synthetic microphones and checks
connection/presence; it does not establish audible quality on users' hardware.
The generated room and sessions were removed with ownership guards.
Original and migration unit tests, lint, TypeScript, and Neon artifact validation
passed. The artifact verifier rejects Firebase endpoints and PostgreSQL URLs.

## Source lock and rollback

After the official release was verified, `scripts/freeze-firebase-source.mjs`
backed up the actual remote Firebase rules, disabled all 24 client write grants,
and suspended the legacy Admin cleanup cron. It did not modify source records.
Read/validation rules and original Worker public handlers are retained. Backups
are ignored by Git. Existing old Firebase tabs should reload the official site.

Firebase and Neon are not bidirectionally synchronized. A rollback requires
reconciling new Neon writes first, restoring the saved Firebase rules and cron,
then dispatching Deploy GitHub Pages with `backend=firebase`. Simply rebuilding
Firebase would expose the old snapshot. Do not overwrite either database blindly.
The existing preview uses the same Neon database, not a second copy.

Teams bot data writes in the preserved legacy Worker are not migrated to Neon;
the source snapshots contain no Teams bindings. Any future Teams integration
needs an explicit Neon adapter before use.

The Neon cron currently removes expired sessions/rate-limit records only. It
does not yet replace the legacy daily deletion of expired rooms. The shared
client rejects entry to expired rooms; their archived records may remain in
Neon until a dedicated cleanup is added.

## Release result

- Release commit: `e3cee825554062e37c822abe61a71299ccd4bbc3`.
- [GitHub Pages deployment](https://github.com/hfakeeeeee/youtube-streaming/actions/runs/46288242629): successful.
- [Independent CI including Firebase fallback build](https://github.com/hfakeeeeee/youtube-streaming/actions/runs/46288224524): successful.
- Official HTML and assets return HTTP 200, use the correct repository base,
  include the Neon endpoint, and have no trial badge.
- The two-browser test with real metadata and two live voice connections also
  passed against the official URL, with zero Firebase requests.
- The recovered `DT9QBW` Owner session remains active; tests used temporary rooms.
- Post-lock source export has the same SHA-256 listed above. Cloudflare reports
  an empty legacy cleanup schedule. Firebase data was preserved exactly.
