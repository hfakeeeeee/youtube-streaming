# Syncbox migration checkpoint

Status: production cutover authorized; current Neon data and recovered Owner
session retained. See [PRODUCTION_REPORT.md](PRODUCTION_REPORT.md) for the
official deployment and rollback procedure. Historical pilot details follow. See
[RUNTIME_REPORT.md](RUNTIME_REPORT.md) for current behavior and media setup;
[PILOT_REPORT.md](PILOT_REPORT.md) records data/identity migration. The assessment
below describes the initial inventory.

## Isolated target

- Neon project: `weathered-sea-24652542` (Syncbox).
- Organization: `org-rapid-math-08863983`.
- Region: `aws-ap-southeast-1`; PostgreSQL 18.
- Default branch: `br-quiet-night-bi3nv53l` (`main`).
- No paid-plan upgrade, production deployment, or source-data mutation performed.

## Source and snapshot

Source project: `syncbox-f1d41`, Realtime Database, not Firestore.
`node scripts/export-firebase.mjs` makes one authenticated, read-only root GET,
saves the exact response with SHA-256 and ETag under ignored `.migration/`,
and logs counts only. Never publish these backups or copy them into public assets.

Snapshot on 2026-11-29: 15 rooms, 75 queue entries, 44 messages,
67 member records, 14 distinct room owners, 14,701,416 bytes.
Other nested data (history, activity, diagnostics, bans, voice) remains in the full snapshot.
This is a point-in-time rehearsal snapshot, not a cutover snapshot: Firebase remains writable.

## Required migration behavior

The owner explicitly requires existing anonymous Owner identities to survive.
A stored UID or room code alone is not proof of ownership. Transfer requires
server-side verification of a Firebase ID token (project audience, issuer,
signature, expiry), then a durable association with the new session identity.
Keep original UID references and bans; never let a newly created anonymous
identity claim imported ownership. The proof step must occur in the original
browser profile/origin while its Firebase identity is still available. A separate
preview origin cannot directly read the production origin's browser storage.
Do not clear IndexedDB, local storage, or Firebase accounts during migration.

The backend migration includes room/queue/chat operations, atomic queue deduplication,
role enforcement, public listings, server time, disconnect presence, and the
voice Worker's membership/publisher checks. The metadata/search/SponsorBlock
requests also currently obtain Firebase App Check tokens in the browser.
Removing only the RTDB SDK does not remove Firebase network dependencies.

Use an isolated API/Worker for the trial and keep Firebase the default until
the owner tests it. Prefer an authenticated server API over direct privileged
Postgres access in the browser. Never put database credentials in VITE variables.
Plan realtime/disconnect behavior explicitly; repeated full-room polling would
overfetch diagnostics and break timely playback/presence behavior.

## Validation so far

Existing baseline: 11 tests, ESLint, frontend TypeScript/Vite build, and Worker
TypeScript check passed. Neon app behavior has not yet been implemented or tested.
Firebase export completed after CLI reauthentication.
Cloudflare authentication completed; isolated Worker provisioning is complete.

Before cutover, verify two-browser playback/chat, duplicate queue writes, offline
presence cleanup, Owner/Co-host/DJ/Listener restrictions, kick/ban enforcement,
voice permission checks, preserved room IDs and Owner recovery, and backend rollback.
Re-export/compare source data before any authorized final cutover.
