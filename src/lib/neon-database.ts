import { ensureNeonSession, neonRequest } from './neon-session';
import { tracePlayback } from './playback-trace';
type Unsubscribe = () => void;
type Listener = (snapshot: DataSnapshot) => void;
interface Reference {
  path: string;
  key: string | null;
}
interface Subscription {
  next: Listener;
  error?: (error: Error) => void;
}
interface Stream {
  room: string;
  socket: WebSocket | null;
  watchers: Map<string, Set<Subscription>>;
  retry: number;
  timer?: number;
  heartbeat?: number;
  disposed: boolean;
  sentAt: number;
}
const streams = new Map<string, Stream>();
const connectionListeners = new Set<Listener>(),
  offsetListeners = new Set<Listener>();
let currentOffset = 0;
export class DataSnapshot {
  constructor(
    private value: any,
    public key: string | null = null,
  ) {}
  val() {
    return this.value ?? null;
  }
  exists() {
    return this.value !== null && this.value !== undefined;
  }
  child(path: string) {
    let value = this.value;
    for (const key of path.split('/')) value = value?.[key];
    return new DataSnapshot(value, path.split('/').at(-1) || null);
  }
}
export function getDatabase() {
  return { backend: 'neon' };
}
export function ref(_database: unknown, path = ''): Reference {
  return { path, key: path.split('/').at(-1) || null };
}
function connection() {
  const active = [...streams.values()].filter((s) => !s.disposed);
  const rooms = active.filter((s) => s.room !== 'public');
  const relevant = rooms.length ? rooms : active;
  return relevant.some((s) => s.socket?.readyState === WebSocket.OPEN);
}
function notifyConnection() {
  const value = new DataSnapshot(connection());
  for (const listener of connectionListeners) listener(value);
}
function deliver(stream: Stream, path: string, message: any) {
  const callbacks = stream.watchers.get(path);
  for (const watcher of callbacks || []) {
    if (message.type === 'error') watcher.error?.(Object.assign(Error(message.message || 'Room read failed'), {code:message.code}));
    else watcher.next(new DataSnapshot(message.value, path.split('/').at(-1) || null));
  }
}
async function connect(stream: Stream) {
  if (stream.disposed) return;
  try {
    const session = await ensureNeonSession();
    if (stream.disposed) return;
    const url = session.endpoint.replace(/^https:/, 'wss:') + '/api/stream/' + stream.room;
    stream.sentAt = Date.now();
    const socket = new WebSocket(url, ['syncbox.v1', 'session.' + session.token]);
    stream.socket = socket;
    socket.onopen = () => {
      tracePlayback('room_socket_open');
      if (stream.disposed) {
        socket.close();
        return;
      }
      stream.retry = 0;
      notifyConnection();
      for (const path of stream.watchers.keys())
        socket.send(JSON.stringify({ type: 'subscribe', path }));
      socket.send('ping');
      stream.heartbeat = window.setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping');
      }, 20000);
    };
    socket.onmessage = (event) => {
      if (stream.disposed || event.data === 'pong') return;
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === 'ready') {
        tracePlayback('room_socket_ready', { milliseconds: Date.now() - stream.sentAt });
        currentOffset = Number(message.serverTime) - (stream.sentAt + Date.now()) / 2;
        for (const listener of offsetListeners) listener(new DataSnapshot(currentOffset));
      } else if (typeof message.path === 'string') deliver(stream, message.path, message);
    };
    socket.onerror = () => {
      /* close schedules reconnect; no mutations are replayed. */
    };
    socket.onclose = (event) => {
      tracePlayback('room_socket_closed', { code: event.code });
      clearInterval(stream.heartbeat);
      if (stream.socket === socket) stream.socket = null;
      notifyConnection();
      if (stream.disposed) return;
      if (event.code === 4001) {
        for (const [path] of stream.watchers)
          deliver(stream, path, {
            type: 'error',
            code: 'session_expired',
            message: 'Phiên Neon hết hạn. Hãy khôi phục Owner.',
          });
        return;
      }
      if (event.code === 4003) {
        for (const [path] of stream.watchers)
          deliver(stream, path, { type: 'error', code:'permission_denied', message: 'Bạn không còn quyền truy cập phòng.' });
        return;
      }
      const delay = Math.min(15000, 500 * 2 ** Math.min(stream.retry++, 5)) + Math.random() * 300;
      stream.timer = window.setTimeout(() => void connect(stream), delay);
    };
  } catch (error) {
    for (const [path] of stream.watchers)
      deliver(stream, path, {
        type: 'error',
        message: error instanceof Error ? error.message : 'Không kết nối được Neon',
      });
  }
}
export function onValue(
  reference: Reference,
  next: Listener,
  error?: (error: Error) => void,
): Unsubscribe {
  const path = reference.path;
  if (path === '.info/connected') {
    connectionListeners.add(next);
    queueMicrotask(() => next(new DataSnapshot(connection())));
    return () => {
      connectionListeners.delete(next);
    };
  }
  if (path === '.info/serverTimeOffset') {
    offsetListeners.add(next);
    queueMicrotask(() => next(new DataSnapshot(currentOffset)));
    return () => {
      offsetListeners.delete(next);
    };
  }
  const room = path === 'publicRooms' ? 'public' : path.match(/^rooms\/([A-Z2-9]{6})\//)?.[1];
  if (!room) throw Error('Unsupported subscription path');
  let stream = streams.get(room);
  if (!stream) {
    stream = { room, socket: null, watchers: new Map(), retry: 0, disposed: false, sentAt: 0 };
    streams.set(room, stream);
    void connect(stream);
  }
  const callbacks = stream.watchers.get(path) || new Set<Subscription>();
  const watcher = { next, error };
  callbacks.add(watcher);
  stream.watchers.set(path, callbacks);
  if (stream.socket?.readyState === WebSocket.OPEN) {
    if (callbacks.size === 1) stream.socket.send(JSON.stringify({ type: 'subscribe', path }));
    else void get(reference).then(next).catch(error);
  }
  const active = stream;
  return () => {
    callbacks.delete(watcher);
    if (!callbacks.size) {
      active.watchers.delete(path);
      if (active.socket?.readyState === WebSocket.OPEN)
        active.socket.send(JSON.stringify({ type: 'unsubscribe', path }));
    }
    if (!active.watchers.size) {
      active.disposed = true;
      clearTimeout(active.timer);
      clearInterval(active.heartbeat);
      active.socket?.close(1000, 'Unsubscribed');
      streams.delete(room);
      notifyConnection();
    }
  };
}
export async function get(reference: Reference) {
  const value = await neonRequest<{ value: any }>(
    '/api/data?path=' + encodeURIComponent(reference.path),
  );
  return new DataSnapshot(value.value, reference.key);
}
export async function set(reference: Reference, value: unknown) {
  await neonRequest('/api/data', { changes: { [reference.path]: value } });
}
export async function update(reference: Reference, value: Record<string, unknown>) {
  const changes = Object.fromEntries(
    Object.entries(value).map(([path, data]) => [
      [reference.path, path].filter(Boolean).join('/'),
      data,
    ]),
  );
  await neonRequest('/api/data', { changes });
}
export function remove(reference: Reference) {
  return set(reference, null);
}
export function push(reference: Reference) {
  return ref(null, reference.path + '/' + crypto.randomUUID().replace(/-/g, ''));
}
export function serverTimestamp() {
  return { '.sv': 'timestamp' };
}
export async function runTransaction(reference: Reference, transform: (value: any) => unknown) {
  const current = await get(reference);
  const value = transform(current.val());
  if (value === undefined) return { committed: false, snapshot: current };
  const result = await neonRequest<{ committed: boolean }>('/api/data', {
    changes: { [reference.path]: value },
    createOnly: true,
  });
  return { committed: result.committed, snapshot: new DataSnapshot(value, reference.key) };
}
// The room hub performs these two disconnect operations for the authenticated
// UID on final socket close (including crashes); arbitrary client cleanup writes
// are never accepted as server-owned actions.
export function onDisconnect(reference: Reference) {
  void reference;
  return { update: async () => undefined, remove: async () => undefined };
}
