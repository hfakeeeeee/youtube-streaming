import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
const account = '9e8a102e715ae8818ea5b486134e691e',
  script = 'syncbox-api';
const config = await readFile(
  join(process.env.APPDATA, 'xdg.config/.wrangler/config/default.toml'),
  'utf8',
);
const token = config.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
if (!token) throw Error('Run wrangler login first');
const backup = '.migration/production-worker-backup';
const modules = JSON.parse(await readFile(backup + '/modules.json', 'utf8'));
const settings = JSON.parse(
  await readFile('.migration/production-worker-settings-backup.json', 'utf8'),
).result;
if (!modules.files?.length || !modules.entry || !settings?.bindings)
  throw Error('Production backup incomplete');
const bundleDir = '.migration/media-bridge-build';
const bridge = await readFile(bundleDir + '/production-media-bridge.js', 'utf8');
if (!bridge.includes('NeonMediaBridge')) throw Error('Named bridge export missing');
const form = new FormData();
const metadata = {
  main_module: modules.entry,
  compatibility_date: settings.compatibility_date,
  compatibility_flags: settings.compatibility_flags || [],
  bindings: [],
  keep_bindings: [...new Set(settings.bindings.map((b) => b.type))],
  keep_assets: true,
  ...(settings.observability ? { observability: settings.observability } : {}),
  ...(settings.limits ? { limits: settings.limits } : {}),
};
form.set('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
for (const file of modules.files) {
  if (basename(file.name) !== file.name) throw Error('Review non-flat original Worker modules');
  const original = await readFile(backup + '/' + file.name);
  const body =
    file.name === modules.entry
      ? Buffer.concat([
          original,
          Buffer.from('\nexport {NeonMediaBridge} from "./neon-media-bridge.mjs";\n'),
        ])
      : original;
  form.set(file.name, new Blob([body], { type: file.type }), file.name);
}
form.set(
  'neon-media-bridge.mjs',
  new Blob([bridge], { type: 'application/javascript+module' }),
  'neon-media-bridge.mjs',
);
const r = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${script}`,
  { method: 'PUT', headers: { Authorization: 'Bearer ' + token }, body: form },
);
const result = await r.json();
if (!r.ok || !result.success)
  throw Error(
    'Bridge upload rejected: ' +
      JSON.stringify(result.errors?.map((e) => ({ code: e.code, message: e.message }))),
  );
const summary = {
  deployed: true,
  script,
  originalMainSHA256: createHash('sha256')
    .update(await readFile(backup + '/' + modules.entry))
    .digest('hex'),
  id: result.result?.deployment_id,
  version: result.result?.version_id,
  keptBindingTypes: metadata.keep_bindings,
};
await writeFile('.migration/media-bridge-deployed.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
