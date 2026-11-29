import pg from 'pg';
import { readFile } from 'node:fs/promises';
const apply = process.argv[2] === '--apply';
const u = new URL(process.env.NEON_DATABASE_URL);
if (
  u.hostname.replace('-pooler', '') !==
    'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' ||
  u.pathname !== '/neondb'
)
  throw Error('Unexpected trial target');
u.hostname = u.hostname.replace('-pooler', '');
u.searchParams.delete('sslmode');
u.searchParams.delete('channel_binding');
const db = new pg.Client({ connectionString: u.toString(), ssl: { rejectUnauthorized: true } });
await db.connect();
try {
  await db.query('BEGIN');
  const existing = await db.query("SELECT to_regclass('syncbox_private.room_versions') AS name");
  if (existing.rows[0].name)
    throw Error('Runtime schema already exists; review a new migration instead');
  await db.query(await readFile('neon/003_room_runtime.sql', 'utf8'));
  await db.query(apply ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ runtimeSchema: true, applied: apply, rolledBack: !apply }));
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally {
  await db.end();
}
