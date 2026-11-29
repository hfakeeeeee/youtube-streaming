import { readFile, readdir } from 'node:fs/promises';
const [backend, directory] = process.argv.slice(2);
if (!['neon', 'firebase'].includes(backend) || !directory)
  throw Error('Usage: verify-backend-build.mjs neon|firebase BUILD_DIRECTORY');
const files = (await readdir(directory + '/assets')).filter((file) => file.endsWith('.js'));
const js = (
  await Promise.all(files.map((file) => readFile(directory + '/assets/' + file, 'utf8')))
).join('\n');
const hasFirebase =
  /firebasedatabase\.app|firebaseio\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseappcheck\.googleapis\.com/.test(
    js,
  );
if (
  backend === 'neon' &&
  (hasFirebase || !js.includes('https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev'))
)
  throw Error('Neon build contains Firebase endpoints or is missing the pilot endpoint');
if (backend === 'firebase' && !hasFirebase)
  throw Error('Firebase rollback build is missing Firebase endpoints');
if (/postgres(?:ql)?:\/\//.test(js)) throw Error('Frontend must not contain PostgreSQL URLs');
console.log(
  JSON.stringify({
    backend,
    buildVerified: true,
    firebaseEndpoints: hasFirebase,
    files: files.length,
  }),
);
