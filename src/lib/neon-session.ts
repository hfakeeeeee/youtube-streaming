import { tracePlayback } from './playback-trace';
const base = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
export const sessionKey = 'syncbox:neon:pilot-session';
export interface NeonSession {
  uid: string;
  token: string;
  endpoint: string;
}
let sessionPromise: Promise<NeonSession> | undefined;
function save(session: NeonSession) {
  localStorage.setItem(sessionKey, JSON.stringify(session));
  return session;
}
export async function ensureNeonSession(): Promise<NeonSession> {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    if (base !== 'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev')
      throw Error('Neon pilot endpoint chưa đúng.');
    const stored = localStorage.getItem(sessionKey);
    if (stored) {
      let saved: NeonSession;
      try {
        saved = JSON.parse(stored);
      } catch {
        throw Error('Phiên Neon đã lưu không hợp lệ. Hãy dùng trang khôi phục Owner.');
      }
      if (saved.endpoint !== base || !saved.uid || !/^[a-f0-9]{64}$/.test(saved.token))
        throw Error('Phiên Neon không khớp bản thử. Hãy dùng trang khôi phục Owner.');
      const response = await fetch(base + '/api/me', {
        headers: { Authorization: 'Bearer ' + saved.token },
      });
      if (!response.ok)
        throw Error(
          response.status === 401
            ? 'Phiên Neon hết hạn. Hãy dùng trang khôi phục Owner.'
            : 'Không kết nối được Neon. Hãy thử lại.',
        );
      const current = await response.json();
      if (current.uid !== saved.uid) throw Error('Danh tính Neon đã thay đổi. Hãy tải lại trang.');
      return saved;
    }
    const response = await fetch(base + '/api/identity/guest', { method: 'POST' });
    const value = await response.json();
    if (!response.ok || !value.uid || !/^[a-f0-9]{64}$/.test(value.token))
      throw Error(value.error || 'Không tạo được phiên khách Neon.');
    return save({ uid: value.uid, token: value.token, endpoint: base });
  })();
  try {
    return await sessionPromise;
  } catch (error) {
    sessionPromise = undefined;
    throw error;
  }
}
export async function neonRequest<T>(path: string, body?: unknown): Promise<T> {
  const session = await ensureNeonSession();
  const startedAt = performance.now();
  const response = await fetch(session.endpoint + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + session.token,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(error => {
    tracePlayback('room_request_failed', { kind: path.startsWith('/api/data') ? (body === undefined ? 'read' : 'write') : 'other', milliseconds: Math.round(performance.now() - startedAt) });
    throw error;
  });
  tracePlayback('room_request', { kind: path.startsWith('/api/data') ? (body === undefined ? 'read' : 'write') : 'other', milliseconds: Math.round(performance.now() - startedAt), status: response.status });
  const value = await response.json();
  if (!response.ok) throw Error(value.error || 'Neon request failed');
  return value as T;
}
window.addEventListener('storage', (event) => {
  if (event.key === sessionKey && event.oldValue !== event.newValue) window.location.reload();
});
