// Read-only, atomic RTDB root export. Credentials stay in the Firebase CLI store.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const project = 'syncbox-f1d41';
const database = 'https://syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app';
const require = createRequire(import.meta.url);
const auth = require(process.env.FIREBASE_TOOLS_AUTH_PATH || join(process.env.APPDATA || '', 'npm/node_modules/firebase-tools/lib/auth.js'));
const account = auth.getGlobalDefaultAccount();
if (!account?.tokens?.refresh_token) throw new Error('Run firebase login first.');
const token = await auth.getAccessToken(account.tokens.refresh_token, [
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/userinfo.email',
]);
const response = await fetch(`${database}/.json`, {
  headers: { Authorization: `Bearer ${token.access_token}`, 'X-Firebase-ETag': 'true' },
  signal: AbortSignal.timeout(60000),
});
if (!response.ok) throw new Error(`Firebase export failed: HTTP ${response.status}`);
const raw = await response.text();
const data = JSON.parse(raw);
if (data !== null && (typeof data !== 'object' || Array.isArray(data))) throw new Error('Unexpected RTDB root');
const sha256 = createHash('sha256').update(raw).digest('hex');
const exportedAt = new Date().toISOString();
const file = `.migration/firebase-${exportedAt.replace(/[:.]/g, '-')}.json`;
await mkdir('.migration', { recursive: true });
await writeFile(file, JSON.stringify({ project, database, exportedAt, etag: response.headers.get('etag'), sha256, raw }), { flag: 'wx' });
const rooms = Object.values(data?.rooms || {});
const count = key => rooms.reduce((sum, room) => sum + Object.keys(room?.[key] || {}).length, 0);
console.log(JSON.stringify({ file, sha256, bytes: Buffer.byteLength(raw), rootKeys: Object.keys(data || {}), rooms: rooms.length, queue: count('queue'), messages: count('messages'), members: count('members'), uniqueOwners: new Set(rooms.map(room => room?.meta?.hostUid).filter(Boolean)).size }));
