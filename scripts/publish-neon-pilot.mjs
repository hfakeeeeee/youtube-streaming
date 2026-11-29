import { resolve, sep } from 'node:path';
import { readdir, realpath, lstat, rm, cp, writeFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const workspace = await realpath('.');
const site = resolve('.migration/recovery-site');
const source = resolve('dist-neon');
const expected = resolve(workspace, '.migration') + sep;
if (
  !(await realpath(site)).startsWith(expected) ||
  !(await realpath(source)).startsWith(workspace + sep)
)
  throw Error('Publish paths escaped the workspace');
function git(args) {
  const r = spawnSync('git', ['-C', site, ...args], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw Error(r.stderr || 'Git publish failed');
  return r.stdout.trim();
}
if (git(['remote', 'get-url', 'origin']) !== 'https://github.com/hfakeeeeee/syncbox-neon-pilot.git')
  throw Error('Unexpected static hosting repository');
if (git(['status', '--porcelain']))
  throw Error('Static hosting checkout has uncommitted files; review before publishing');
const checked = spawnSync(
  process.execPath,
  ['scripts/verify-backend-build.mjs', 'neon', 'dist-neon'],
  { encoding: 'utf8', windowsHide: true },
);
if (checked.status !== 0) throw Error(checked.stderr);
if (!(await readFile(source + '/index.html', 'utf8')).includes('/syncbox-neon-pilot/assets/'))
  throw Error('Wrong frontend base path');
// Only remove generated files in the verified static checkout. Keep its .git
// history, and never touch source, credentials, backups or production hosting.
for (const name of await readdir(site)) {
  if (name === '.git') continue;
  const path = resolve(site, name);
  const real = await realpath(path);
  if (!path.startsWith(site + sep) || !real.startsWith(site + sep))
    throw Error('Unsafe static artifact path');
  if ((await lstat(path)).isSymbolicLink()) throw Error('Unexpected static artifact symlink');
  await rm(path, { recursive: true, force: false });
}
for (const name of await readdir(source)) {
  if (name.startsWith('.git') || name.startsWith('.env')) throw Error('Unexpected build file');
  await cp(resolve(source, name), resolve(site, name), { recursive: true });
}
await writeFile(site + '/.nojekyll', '');
git(['add', '--all']);
if (!git(['diff', '--cached', '--name-only'])) {
  console.log('Pilot assets already current');
  process.exit(0);
}
git(['commit', '-m', 'Publish Syncbox Neon room and realtime pilot']);
git(['push', 'origin', 'main']);
console.log(
  JSON.stringify({
    published: true,
    url: 'https://hfakeeeeee.github.io/syncbox-neon-pilot/',
    sourceFirebaseUntouched: true,
  }),
);
