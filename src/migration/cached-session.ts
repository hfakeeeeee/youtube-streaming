export interface CachedFirebaseSession { uid: string; idToken?: string; refreshToken?: string }
export interface SessionScan { session: CachedFirebaseSession | null; stores: Record<string, string> }

export function parseStoredSession(value: unknown, apiKey: string): CachedFirebaseSession | null {
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return null; } }
  if (!value || typeof value !== 'object') return null;
  const user = value as { uid?: unknown; apiKey?: unknown; stsTokenManager?: { accessToken?: unknown; refreshToken?: unknown } };
  if (typeof user.uid !== 'string' || !user.uid || user.uid.length > 128 || (user.apiKey !== undefined && user.apiKey !== apiKey)) return null;
  const idToken = user.stsTokenManager?.accessToken;
  const refreshToken = user.stsTokenManager?.refreshToken;
  if (!(typeof idToken === 'string' && idToken) && !(typeof refreshToken === 'string' && refreshToken)) return null;
  return { uid: user.uid, ...(typeof idToken === 'string' && idToken ? { idToken } : {}), ...(typeof refreshToken === 'string' && refreshToken ? { refreshToken } : {}) };
}

// Read the SDK's persisted record without constructing Auth. Auth startup can
// reload a user over the network and clear persistence when that request fails
// with an auth error. Recovery must not mutate the source browser's session.
async function indexedRecord(key: string): Promise<{ value?: unknown; status: string }> {
  try {
    if (typeof indexedDB.databases === 'function' && !(await indexedDB.databases()).some(db => db.name === 'firebaseLocalStorageDb')) return { status: 'empty' };
    return await new Promise(resolve => {
      let done = false;
      let db: IDBDatabase | undefined;
      const finish = (result: { value?: unknown; status: string }) => { if (done) return; done = true; clearTimeout(timer); db?.close(); resolve(result); };
      const timer = setTimeout(() => finish({ status: 'unavailable' }), 3000);
      const request = indexedDB.open('firebaseLocalStorageDb');
      request.onupgradeneeded = () => { request.transaction?.abort(); finish({ status: 'empty' }); };
      request.onerror = () => finish({ status: 'unavailable' });
      request.onblocked = () => finish({ status: 'unavailable' });
      request.onsuccess = () => {
        db = request.result;
        if (done) { db.close(); return; }
        if (!db.objectStoreNames.contains('firebaseLocalStorage')) { finish({ status: 'empty' }); return; }
        try {
          const transaction = db.transaction('firebaseLocalStorage', 'readonly');
          transaction.onabort = () => finish({ status: 'unavailable' });
          const read = transaction.objectStore('firebaseLocalStorage').get(key);
          read.onerror = () => finish({ status: 'unavailable' });
          read.onsuccess = () => finish({ value: read.result?.value, status: read.result?.value ? 'found' : 'empty' });
        } catch { finish({ status: 'unavailable' }); }
      };
    });
  } catch { return { status: 'unavailable' }; }
}

export async function readCachedFirebaseSession(apiKey: string): Promise<SessionScan> {
  const key = `firebase:authUser:${apiKey}:[DEFAULT]`;
  const stores: Record<string, string> = {};
  const sessions: CachedFirebaseSession[] = [];
  const indexed = await indexedRecord(key);
  stores.IndexedDB = indexed.status;
  const first = parseStoredSession(indexed.value, apiKey);
  if (first) sessions.push(first);
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const raw = window[name].getItem(key);
      stores[name] = raw ? 'found' : 'empty';
      const parsed = parseStoredSession(raw, apiKey);
      if (parsed) sessions.push(parsed);
    } catch { stores[name] = 'unavailable'; }
  }
  if (new Set(sessions.map(session => session.uid)).size > 1) throw new Error('Có nhiều phiên Firebase khác nhau trong trình duyệt. Giữ tab Owner đang mở và báo mình để chuyển đúng phiên, không xóa dữ liệu trình duyệt.');
  return { session: sessions[0] || null, stores };
}
