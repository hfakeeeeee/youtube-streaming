import pg from 'pg';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const room = process.argv[2];
if (room !== 'DT9QBW') throw Error('This recovery is authorized only for room DT9QBW');
const url = new URL(process.env.NEON_DATABASE_URL);
if (url.hostname.replace('-pooler','') !== 'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' || url.pathname !== '/neondb') throw Error('Unexpected pilot target');
url.hostname=url.hostname.replace('-pooler','');url.searchParams.delete('sslmode');url.searchParams.delete('channel_binding');
const db=new pg.Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true}});
await db.connect();
try {
  await db.query('BEGIN');
  const table=await db.query("SELECT to_regclass('syncbox_private.recovery_grants') AS name");
  if (!table.rows[0].name) await db.query(await readFile('neon/002_admin_recovery.sql','utf8'));
  const result=await db.query("SELECT data->>'hostUid' AS uid FROM syncbox_private.documents WHERE path=$1", [`rooms/${room}/meta`]);
  const uid=result.rows[0]?.uid;
  if (!uid) throw Error('Imported owner missing');
  const count=await db.query("SELECT count(*)::int AS n FROM syncbox_private.documents WHERE path LIKE 'rooms/%/meta' AND data->>'hostUid'=$1",[uid]);
  if (count.rows[0].n!==1) throw Error('Owner identity covers additional rooms; review scope first');
  const token=randomBytes(32).toString('hex');
  const digest=createHash('sha256').update(token).digest('hex');
  const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
  await db.query('INSERT INTO syncbox_private.recovery_grants(token_hash,uid,room_id,expires_at) VALUES($1,$2,$3,$4)',[digest,uid,room,expiresAt]);
  const file=`.migration/owner-recovery-${room}-${Date.now()}.json`;
  await mkdir('.migration',{recursive:true});
  await writeFile(file,JSON.stringify({type:'syncbox-owner-recovery-v1',endpoint:'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev',roomId:room,token,expiresAt},null,2),{flag:'wx'});
  await db.query('COMMIT');
  console.log(JSON.stringify({file,room,expiresAt,singleUse:true,firebaseUntouched:true}));
} catch(error){await db.query('ROLLBACK');throw error;}finally{await db.end();}
