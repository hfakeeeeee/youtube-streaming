// Reversible cutover lock. Changes rules/schedules only, never source records.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const auth = require(join(process.env.APPDATA, 'npm/node_modules/firebase-tools/lib/auth.js'));
const account = auth.getGlobalDefaultAccount();
const token = await auth.getAccessToken(account.tokens.refresh_token, [
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/userinfo.email',
]);
const endpoint = 'https://syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app/.settings/rules.json';
const headers = { Authorization: `Bearer ${token.access_token}` };
const response = await fetch(endpoint, { headers });
if (!response.ok) throw Error('Cannot back up Firebase rules: ' + response.status);
const original = await response.text();
const rules = JSON.parse(original);
await writeFile('.migration/firebase-rules-before-production.json', original, { flag: 'wx' });
let count = 0;
function freeze(value) {
  for (const [key, child] of Object.entries(value)) {
    if (key === '.write') { value[key] = false; count++; }
    else if (child && typeof child === 'object') freeze(child);
  }
}
freeze(rules);
if (!count || !rules.rules) throw Error('Unexpected Firebase rules');
rules.rules['.write'] = false;
const locked = JSON.stringify(rules);
const update = await fetch(endpoint, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: locked });
if (!update.ok) throw Error('Firebase rules update failed: ' + update.status);
const verify = await fetch(endpoint, { headers });
if (!verify.ok || JSON.stringify(await verify.json()) !== JSON.stringify(rules)) throw Error('Firebase rules verification failed');
await writeFile('.migration/firebase-rules-production-locked.json', locked);
console.log(JSON.stringify({ firebaseSourceDataModified: false, clientWritesDisabled: true, writeRules: count }));

// Legacy cleanup uses Admin credentials and bypasses rules: suspend its cron.
const config = await readFile(join(process.env.APPDATA, 'xdg.config/.wrangler/config/default.toml'), 'utf8');
const cfToken = config.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
if (!cfToken) throw Error('Cloudflare login required');
const schedules = 'https://api.cloudflare.com/client/v4/accounts/9e8a102e715ae8818ea5b486134e691e/workers/scripts/syncbox-api/schedules';
const cfHeaders = { Authorization: 'Bearer ' + cfToken, 'Content-Type': 'application/json' };
const before = await fetch(schedules, { headers: cfHeaders });
const saved = await before.json();
if (!before.ok || !saved.success) throw Error('Cannot back up cleanup schedule');
await writeFile('.migration/firebase-cleanup-schedules-before-production.json', JSON.stringify(saved), { flag: 'wx' });
const stopped = await fetch(schedules, { method: 'PUT', headers: cfHeaders, body: '[]' });
if (!stopped.ok || !(await stopped.json()).success) throw Error('Cleanup schedule suspension failed');
const after = await fetch(schedules, { headers: cfHeaders });
const checked = await after.json();
if (!after.ok || !checked.success || !Array.isArray(checked.result?.schedules) || checked.result.schedules.length) throw Error('Cleanup schedule verification failed');
console.log(JSON.stringify({ legacyFirebaseCleanupPaused: true, previousSchedules: saved.result.schedules.length }));
