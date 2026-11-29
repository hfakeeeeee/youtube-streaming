import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { canonical, decodeExport, documents, reconstruct, checksum } from './syncbox-data.mjs';

const [mode, file] = process.argv.slice(2);
if (!['dry-run', 'import', 'compare'].includes(mode) || !file) throw new Error('Usage: node --env-file=.env.migration.local scripts/migrate-neon.mjs dry-run|import|compare SNAPSHOT');
const url = new URL(process.env.NEON_DATABASE_URL);
if (url.hostname.replace('-pooler', '') !== 'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' || url.pathname !== '/neondb') throw new Error('Target is not the isolated Syncbox pilot branch');
// DDL and transaction state use a direct TLS connection, never a transaction pooler.
url.hostname = url.hostname.replace('-pooler', '');
url.searchParams.delete('sslmode'); url.searchParams.delete('channel_binding');
const snapshot = JSON.parse(await readFile(file, 'utf8'));
const source = decodeExport(snapshot);
const rows = documents(source);
if (canonical(reconstruct(rows)) !== canonical(source)) throw new Error('Snapshot codec mismatch');
const db = new pg.Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 30000 });
await db.connect();
try {
  if (mode !== 'compare') {
    await db.query('BEGIN');
    try {
      await db.query(await readFile(new URL('../neon/001_storage.sql', import.meta.url), 'utf8'));
      await db.query("SELECT pg_advisory_xact_lock(hashtext('syncbox-migration'))");
      const existing = await db.query('SELECT count(*)::integer AS n FROM syncbox_private.documents');
      if (existing.rows[0].n !== 0) throw new Error('Target already contains data; import refuses to overwrite it');
      for (let offset = 0; offset < rows.length; offset += 250) {
        const batch = rows.slice(offset, offset + 250);
        await db.query('INSERT INTO syncbox_private.documents(path,data) SELECT x.path,x.data FROM jsonb_to_recordset($1::jsonb) AS x(path text,data jsonb)', [JSON.stringify(batch)]);
      }
      await db.query('INSERT INTO syncbox_private.imports(checksum,source_project,document_count) VALUES($1,$2,$3)', [snapshot.sha256, snapshot.project, rows.length]);
      const saved = await db.query('SELECT path,data FROM syncbox_private.documents ORDER BY path');
      if (canonical(reconstruct(saved.rows)) !== canonical(source)) throw new Error('Imported data mismatch');
      await db.query(mode === 'import' ? 'COMMIT' : 'ROLLBACK');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  } else {
    const saved = await db.query('SELECT path,data FROM syncbox_private.documents ORDER BY path');
    if (canonical(reconstruct(saved.rows)) !== canonical(source)) throw new Error('Stored data differs from the supplied snapshot');
  }
  console.log(JSON.stringify({ mode, verified: true, documents: rows.length, rooms: Object.keys(source.rooms || {}).length, sha256: checksum(canonical(source)), sourceUntouched: true }));
} finally { await db.end(); }
