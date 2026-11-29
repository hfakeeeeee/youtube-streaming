import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { parseStoredSession, readCachedFirebaseSession } from '../src/migration/cached-session';

const apiKey = 'test-syncbox-key';
const key = `firebase:authUser:${apiKey}:[DEFAULT]`;
const persisted = { uid: 'original-owner', apiKey, stsTokenManager: { accessToken: 'stored-id-token', refreshToken: 'stored-refresh-credential' } };
const storage = (value: string | null = null) => ({ getItem: (name: string) => name === key ? value : null });
function setup(local: string | null = null, session: string | null = null) {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage(local), sessionStorage: storage(session) } });
}
async function seed() {
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('firebaseLocalStorageDb', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('firebaseLocalStorage', { keyPath: 'fbase_key' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('firebaseLocalStorage', 'readwrite');
      transaction.objectStore('firebaseLocalStorage').put({ fbase_key: key, value: persisted });
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}
test('reads existing IndexedDB session without deleting or rewriting Firebase storage', async () => {
  setup(); await seed();
  const first = await readCachedFirebaseSession(apiKey);
  assert.deepEqual(first.session, { uid: 'original-owner', idToken: 'stored-id-token', refreshToken: 'stored-refresh-credential' });
  assert.equal(first.stores.IndexedDB, 'found');
  assert.deepEqual(await readCachedFirebaseSession(apiKey), first);
});
test('supports Firebase local/session persistence fallback without creating an IndexedDB database', async () => {
  setup(JSON.stringify(persisted));
  assert.equal((await readCachedFirebaseSession(apiKey)).session?.uid, 'original-owner');
  assert.equal((await indexedDB.databases()).length, 0);
  setup(null, JSON.stringify(persisted));
  assert.equal((await readCachedFirebaseSession(apiKey)).session?.uid, 'original-owner');
});
test('diagnoses blocked or empty persistence without creating a new anonymous identity', async () => {
  setup();
  assert.equal((await readCachedFirebaseSession(apiKey)).session, null);
  Object.defineProperty(window, 'localStorage', { get() { throw Error('Blocked'); } });
  Object.defineProperty(window, 'sessionStorage', { get() { throw Error('Blocked'); } });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get() { throw Error('Blocked'); } });
  const result = await readCachedFirebaseSession(apiKey);
  assert.equal(result.session, null);
  assert.deepEqual(Object.values(result.stores), ['unavailable', 'unavailable', 'unavailable']);
});
test('rejects another app key, malformed records and ambiguous stored owners', async () => {
  assert.equal(parseStoredSession({ ...persisted, apiKey: 'another-app' }, apiKey), null);
  assert.equal(parseStoredSession('{bad-json', apiKey), null);
  setup(JSON.stringify(persisted), JSON.stringify({ ...persisted, uid: 'different-owner' }));
  await assert.rejects(() => readCachedFirebaseSession(apiKey), /nhiều phiên/);
});
