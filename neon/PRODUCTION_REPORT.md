# Syncbox production cutover

Official site: https://hfakeeeeee.github.io/youtube-streaming/

The owner authorized deployment to the existing site and retention of current
Neon data. GitHub Pages now offers a manual backend selector, defaulting to
Neon. The Firebase build remains available. No paid plan or credentials were
added to the repository.

## Data and identity

The populated branch is `br-mute-bar-bi4p5vpb` in project
`weathered-sea-24652542`. Its existing endpoint and session storage key remain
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

After the official release is verified, `scripts/freeze-firebase-source.mjs`
backs up the actual remote Firebase rules, disables all client write grants,
and suspends the legacy Admin cleanup cron. It does not modify source records.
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
