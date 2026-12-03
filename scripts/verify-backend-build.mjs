import { readFile, readdir } from 'node:fs/promises';
const [backend, directory] = process.argv.slice(2);
if (!['neon', 'firebase'].includes(backend) || !directory)
  throw Error('Usage: verify-backend-build.mjs neon|firebase BUILD_DIRECTORY');
const files = (await readdir(directory + '/assets')).filter((file) => file.endsWith('.js'));
const contents=await Promise.all(files.map(async file=>({file,text:await readFile(directory+'/assets/'+file,'utf8')})));
const probeFiles=contents.filter(x=>/^FirebaseConnectivity-[\w-]+\.js$/.test(x.file));
const js=contents.filter(x=>!probeFiles.includes(x)).map(x=>x.text).join('\n');
const allJS=contents.map(x=>x.text).join('\n');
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
if (/postgres(?:ql)?:\/\//.test(allJS)) throw Error('Frontend must not contain PostgreSQL URLs');
for(const probe of probeFiles)if(/initializeApp\(|signInAnonymously|identity\/guest/.test(probe.text))throw Error('Connectivity diagnostics must not initialize Firebase or create identities');
console.log(
  JSON.stringify({
    backend,
    buildVerified: true,
    firebaseEndpoints: hasFirebase,
    files: files.length,
    lazyReadOnlyDiagnostics:probeFiles.length,
  }),
);
