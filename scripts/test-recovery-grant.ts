import pg from 'pg';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { redeemGrantSQL } from '../worker/src/recovery-grant';

const url = new URL(process.env.NEON_DATABASE_URL!);
if (url.hostname.replace('-pooler', '') !== 'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech') throw Error('Unexpected target');
url.hostname = url.hostname.replace('-pooler', ''); url.searchParams.delete('sslmode'); url.searchParams.delete('channel_binding');
const db = new pg.Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true } });
await db.connect();
try {
  await db.query('BEGIN');
  const { rows } = await db.query("SELECT data->>'hostUid' AS uid FROM syncbox_private.documents WHERE path='rooms/DT9QBW/meta'");
  const uid = rows[0].uid;
  const grant = randomBytes(32).toString('hex');
  const session = randomBytes(32).toString('hex');
  await db.query("INSERT INTO syncbox_private.recovery_grants(token_hash,uid,room_id,expires_at) VALUES($1,$2,'DT9QBW',now()+interval '1 minute')", [grant, uid]);
  const result = await db.query(redeemGrantSQL, [grant, session]);
  assert.equal(result.rows[0]?.uid, uid);
  assert.equal((await db.query(redeemGrantSQL, [grant, randomBytes(32).toString('hex')])).rows.length, 0);
  assert.equal((await db.query('SELECT source FROM syncbox_private.sessions WHERE token_hash=$1', [session])).rows[0].source, 'admin_recovery');
  const expired = randomBytes(32).toString('hex');
  await db.query("INSERT INTO syncbox_private.recovery_grants(token_hash,uid,room_id,expires_at) VALUES($1,$2,'DT9QBW',now()-interval '1 second')", [expired, uid]);
  assert.equal((await db.query(redeemGrantSQL, [expired, randomBytes(32).toString('hex')])).rows.length, 0);
  const mismatch = randomBytes(32).toString('hex');
  await db.query("INSERT INTO syncbox_private.recovery_grants(token_hash,uid,room_id,expires_at) VALUES($1,'wrong-owner','DT9QBW',now()+interval '1 minute')", [mismatch]);
  assert.equal((await db.query(redeemGrantSQL, [mismatch, randomBytes(32).toString('hex')])).rows.length, 0);
  console.log('Verified: one-use grant, original UID, expired/replayed/mismatched grants rejected; test writes rolled back.');
} finally { await db.query('ROLLBACK'); await db.end(); }
