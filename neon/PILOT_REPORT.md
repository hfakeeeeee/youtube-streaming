# Syncbox Neon checkpoint — 2026-11-29

## Result

Full source snapshot copied to an isolated trial branch and verified. Production
still uses Firebase. The selectable Neon room/queue/chat/playback backend and
WebSocket presence are now implemented and tested. Media handlers are adapted,
but live YouTube search and voice require separate pilot Worker secrets.
See [RUNTIME_REPORT.md](RUNTIME_REPORT.md) for the current implementation/checks.

| Resource | Target |
| --- | --- |
| Project | `weathered-sea-24652542` |
| Trial branch | `br-mute-bar-bi4p5vpb` (`migration-pilot`) |
| Untouched default branch | `br-quiet-night-bi3nv53l` (`main`) |
| API | `https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev` |
| Full trial app | `https://hfakeeeeee.github.io/syncbox-neon-pilot/` |
| Identity recovery page | `https://hfakeeeeee.github.io/syncbox-neon-pilot/neon-recovery.html` |
| Static hosting repo | `hfakeeeeee/syncbox-neon-pilot` |

The hosting repo contains only the built trial app/recovery page and public assets.
No Firebase data, session tokens, database credentials, or migration snapshots
were published. Production repository and Worker have not been redeployed.
No plan upgrade or production environment changes were made.

## Data verification

- Source: Firebase RTDB `syncbox-f1d41`.
- Snapshot: 15 rooms, 75 queue entries, 44 messages, 67 member records,
  14 distinct owners, 14,701,416 bytes.
- Imported rows: 57,008, including every diagnostic and nested source section.
- Reconstructed source SHA-256:
  `078db3f4ebd9ffe39dcd4b9c47eee55c0730ce27c5c1ad5145ab7e7f332c1be1`.
- Dry-run executed real schema/import SQL and rolled back. Applied import then
  matched the snapshot in a separate comparison connection.
- This remains a rehearsal snapshot: Firebase stayed writable throughout.

Credentials and exports remain in ignored `.env.migration.local` / `.migration/`.
Importer pins the trial endpoint and database, uses direct verified TLS, refuses
to overwrite existing data, and commits the full import atomically.
Private tables have RLS enabled without public policies or browser grants.
No Data API was enabled. The Worker accesses Neon server-side.

```powershell
node --env-file=.env.migration.local scripts/migrate-neon.mjs dry-run SNAPSHOT_FILE
node --env-file=.env.migration.local scripts/migrate-neon.mjs import SNAPSHOT_FILE
node --env-file=.env.migration.local scripts/migrate-neon.mjs compare SNAPSHOT_FILE
npm run test:migration
```

Dry-run/import requires an empty trial target; compare can run after import.

## Identity recovery

The user requires original anonymous Owner identities to survive. Recovery page
uses the same GitHub Pages origin, default Firebase app and public configuration
as production, allowing the original browser profile's Auth IndexedDB session to
be read without touching production hosting. No anonymous sign-in, sign-out,
Firebase data writes or ownership rewrites occur.

Recovery v2 reads the persisted Firebase record directly from IndexedDB,
localStorage or sessionStorage without constructing Auth or making browser-side
Firebase requests. SDK initialization can reload/clear a user before returning
`currentUser`; recovery must not use that as evidence that no stored session exists.
The original browser-specific failure has not yet been confirmed resolved.
Both deployed pages have the same API-key fingerprint and Firebase project;
live App Check enforcement checks returned UNENFORCED for Auth and RTDB.
Diagnostics expose only storage availability/found/empty state, never credentials.

If a cached ID token is expired, the Worker can renew it using the stored refresh
credential at the fixed Google Secure Token endpoint, then verify the returned
token's signature/project and match the original UID. The refresh credential is
never stored, logged, or returned by the Worker. It is sent over HTTPS only after
the user clicks recovery. Existing Firebase browser storage is never rewritten.
REST reference: https://firebase.google.com/docs/reference/rest/auth#section-refresh-token.

The user clicks the recovery button. `/api/identity/firebase` verifies RS256
signature, audience, issuer, expiry, issued-at, auth-time and subject. An unverified
UID or room code never establishes identity. Original UID references are retained.
It issues a 256-bit random 30-day pilot session, stores only SHA-256 in Neon, and
returns the imported rooms owned by that UID. The browser stores the session at
`syncbox:neon:pilot-session`; no credentials go in URLs or logs.

`/api/me`, room APIs and WebSockets require that session. `/api/health` is public.
Browser origin checks and separate identity/app/write/media rate limits protect
the endpoints. PostgreSQL compare-and-swap serializes room writes; source-style
permissions are checked server-side before every write and subscribed read.

The user confirmed successful administrator Owner recovery; the database shows
the DT9QBW grant redeemed and a corresponding active session.
The user subsequently confirmed clearing all data for the GitHub Pages origin;
v2 reports all three stores empty. Without another surviving session, browser
Firebase credentials cannot be reconstructed from the room's stored owner UID.

Administrator recovery was prepared for the explicitly identified room DT9QBW.
The imported UID owns exactly one room. `002_admin_recovery.sql` and
`scripts/issue-owner-recovery.mjs DT9QBW` issue a 256-bit, single-use, 24-hour grant
to an ignored local JSON file. Only its hash is stored in the private grant table.
No public endpoint can issue grants, and a room code alone cannot redeem one.
The recovery page accepts that file and calls `/api/identity/recovery`.
One SQL statement consumes the grant and creates an `admin_recovery` session
for the original UID, checking the imported room still has that owner. No room
or Firebase ownership fields are rewritten. The trial session remains valid for
30 days. The administrator can issue another grant if browser storage is lost again.

`node --env-file=.env.migration.local --import=tsx scripts/test-recovery-grant.ts`
verified real PostgreSQL redemption, original UID, replay rejection, expiry,
and changed-owner mismatch; all test data was rolled back. The real user's
grant was not consumed by testing. Source browser session recovery is no longer
required for this administrator-approved path.

Do not clear browser data before migration is complete. Future production auth
must define renewal/revocation and multi-device recovery. Standard JWT verification
does not itself detect a Firebase account revoked after token issuance; this
checkpoint relies on token expiry. Reference:
https://firebase.google.com/docs/auth/admin/verify-id-tokens.

## Validation and remaining work

11 existing tests and 10 migration/security tests pass, along with ESLint,
frontend build and Worker TypeScript checking. Signed-JWT regressions cover wrong
project/issuer, expired/future claims and tampered signature. Live checks: health
200; missing session and fake token 401; disallowed origin 403. Recovery HTML and
all its JS assets return 200. Additional v2 tests cover cached storage fallback,
unavailable/ambiguous persistence, preserving source records, expired-token refresh,
rejection of mismatched identities and unverified refresh responses. Live v2 checks
reject forged ID tokens and invalid refresh credentials with 401.

Remaining: configure the media secrets and test live search/audio/voice, have the
user test the separate app on the company network, then explicitly plan cutover.
The pilot Worker does not have production YouTube or SFU secrets; configure these
explicitly or design a server integration. Do not silently disable production
App Check or read production secrets from logs. Re-export and compare source data
before an explicitly authorized final cutover.
