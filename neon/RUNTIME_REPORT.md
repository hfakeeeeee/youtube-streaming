# Syncbox Neon runtime pilot — 2026-11-29

Historical pilot report. Superseded for current deployment/media configuration
by [PRODUCTION_REPORT.md](PRODUCTION_REPORT.md).

Production hosting, production Worker bindings/secrets and Firebase source data
remain unchanged. Work is on git branch `migration/neon-pilot` and Neon branch
`br-mute-bar-bi4p5vpb`, project `weathered-sea-24652542`. No paid-plan upgrade.

Trial app: https://hfakeeeeee.github.io/syncbox-neon-pilot/
Recovered room: https://hfakeeeeee.github.io/syncbox-neon-pilot/#/room/DT9QBW
Recovery page moved to `/syncbox-neon-pilot/neon-recovery.html`.

## Backend selection

`npm run dev` / `npm run build` continue to select Firebase. `dev:neon` /
`build:neon` select the separate Neon API and database transport through Vite
aliases; original room operations remain shared. Neon build does not import
Firebase SDKs or contain Firebase network endpoints. A visible Neon trial badge
and connection dashboard identify the backend. PostgreSQL credentials stay
server-side. Ignored `.env.neon.local` contains only public frontend settings.

`node scripts/verify-backend-build.mjs neon dist-neon` verifies Neon endpoint,
absence of Firebase endpoints and absence of PostgreSQL connection strings.
The same verifier supports `firebase dist` for the fallback build.

Firebase remains independently writable. Switching the build does not synchronize
trial edits back to Firebase or restore deleted browser Firebase credentials.
Existing Owner recovery restored the original UID on Neon only.

## Server and realtime

- Private Neon documents retain all 57,008 imported records. Recent log reads use
  indexed `event_time` and LIMIT 100; the full archive remains stored.
- `003_room_runtime.sql` was dry-run/rolled back, then applied only to the trial.
  Room versions and an atomic SQL function prevent lost concurrent updates and
  duplicate queue additions. Authorization uses the same immutable old snapshot
  as the expected version; conflicts re-read/revalidate, not blindly replay writes.
- Existing trusted Firebase rule expressions are compiled at build time into
  ordinary Worker functions. There is no request-controlled eval. Server checks
  reads, merged writes, validation, bans, server timestamps and queue/member caps.
  Additional guards prevent cross-room/prototype paths, owner spoofing in public
  listings, changing Owner to a nonmember and deleting chat throttle timestamps.
- A SQLite-backed Cloudflare Durable Object per room streams via hibernating
  WebSockets. Neon stays the durable data source. Connections authenticate with
  a session subprotocol; long-lived session credentials never enter URL queries.
  Subscriptions are permission-checked on data and membership changes, and
  removed/banned members' streams close. Client does not replay mutations.
- Final socket close marks that UID offline and clears voice presence; multiple
  tabs preserve presence until the last socket closes. Heartbeat timeout cleanup
  handles broken connections. Imported online flags/voice sessions are not
  treated as live users. Ownership is never transferred due to disconnect.
- Pilot KV quota namespace is separate from production. API and per-UID media/
  write rate limits are separate from identity issuance limits.
- PWA cache namespaces include the service-worker scope, preventing the trial
  from deleting the production app's cache. Notification focus stays in scope.

Cloudflare reference: https://developers.cloudflare.com/durable-objects/.

## Media configuration still needed

Configure these secrets on **syncbox-neon-pilot**, not the production Worker:

```text
YOUTUBE_API_KEY
CLOUDFLARE_REALTIME_APP_ID
CLOUDFLARE_REALTIME_APP_SECRET
```

The user said they would supply them. Secret values cannot be read back from the
old Worker. The pilot health endpoint reports only whether YouTube/voice are
configured. The voice adapter authenticates Neon membership and uses live Neon
publisher presence; it retains SFU capability binding. It does not call Firebase
Auth/RTDB/App Check for normal room/media traffic. Identity-recovery endpoints
alone can validate/refresh a surviving Firebase credential during migration.

Until secrets are supplied, search/playlist endpoints return a setup error and
voice is unavailable. Pasting a video link retains the existing metadata fallback.
Live microphone/SFU media tests must follow secret configuration. The browser
queue/chat smoke test mocks video metadata; it does not prove audio playback.

## Checks

- 11 original tests and 19 migration/auth/room/voice-policy tests pass.
- ESLint, frontend TypeScript/build and Worker typecheck pass.
- Both Firebase fallback and Neon builds pass backend artifact verification.
- Actual PostgreSQL tests verified concurrent writes, duplicate atomicity,
  listener restrictions, chat, bans and single-use Owner recovery.
- Deployed API tests used two authenticated WebSockets to verify queue/chat,
  denied listener playback control, disconnect cleanup and ban enforcement.
- Headless Chrome with two isolated contexts verified UI create/join, Owner,
  queue/chat synchronization and session restoration after reload, with zero
  Firebase requests. Media metadata was mocked explicitly.
- The same two-context browser test also passed against the published GitHub
  Pages artifact, not only the local Vite server. Generated test cleanup checks
  the room's temporary name and owning test identity before deleting fixtures.
- GitHub Actions independently passed clean installs, unit tests, typecheck,
  lint, rule regeneration, and both backend builds on the runtime commit.
- All generated test rooms/sessions were cleaned. The original snapshot still
  reconstructs to SHA-256
  `078db3f4ebd9ffe39dcd4b9c47eee55c0730ce27c5c1ad5145ab7e7f332c1be1`.
- `DT9QBW` Owner grant is redeemed and a corresponding session is active. No
  imported user room was edited by automated tests.

Local live test commands require the ignored migration environment and create
only temporary test fixtures on the pinned trial endpoint:

```powershell
node --env-file=.env.migration.local --import=tsx scripts/test-room-store.ts
node --env-file=.env.migration.local scripts/test-neon-room-api.mjs
npm run dev:neon -- --host 127.0.0.1 --port 5173
node --env-file=.env.migration.local scripts/test-neon-browser.mjs
```

The browser script uses installed Windows Chrome. CI runs credential-free checks
for this branch and never deploys production. Production cutover still requires
the user's separate authorization, current-data reconciliation and media tests.
