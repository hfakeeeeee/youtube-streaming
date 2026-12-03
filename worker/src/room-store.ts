import { neon } from '@neondatabase/serverless';
import { applyChanges, at, canRead, pathSegments, put, type Tree } from './room-policy';

export interface RoomEnv {
  NEON_DATABASE_URL: string;
}
const logs = new Set(['messages', 'history', 'activity', 'diagnostics']);
const sections = ['meta', 'members', 'bans', 'queue', 'voice', 'playback'];
export function database(env: RoomEnv) {
  const u = new URL(env.NEON_DATABASE_URL);
  if (
    u.hostname.replace('-pooler', '') !==
      'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' ||
    u.pathname !== '/neondb'
  )
    throw Error('Pilot target mismatch');
  return neon(env.NEON_DATABASE_URL);
}
function assemble(rows: Array<{ path: string; data: any }>): Tree {
  const root: Tree = {};
  for (const row of rows) put(root, pathSegments(row.path), row.data);
  return root;
}
export function roomFromPath(path: string) {
  const keys = pathSegments(path);
  if (
    !['rooms', 'publicRooms', 'roomExpirations'].includes(keys[0]) ||
    !/^[A-Z2-9]{6}$/.test(keys[1])
  )
    throw Error('Invalid room path');
  return keys[1];
}
async function loadBase(env: RoomEnv, room: string, extraPaths: string[] = []) {
  const sql = database(env);
  const paths = [
    ...sections.map((section) => `rooms/${room}/${section}`),
    `publicRooms/${room}`,
    `roomExpirations/${room}`,
    ...extraPaths,
  ];
  const result = await sql.transaction(
    [
      sql`SELECT revision FROM syncbox_private.room_versions WHERE room_id=${room}`,
      sql`SELECT path,data FROM syncbox_private.documents WHERE path=ANY(${paths}::text[])`,
    ],
    { isolationLevel: 'RepeatableRead', readOnly: true },
  );
  return {
    revision: Number(result[0][0]?.revision || 0),
    root: assemble(result[1] as Array<{ path: string; data: any }>),
  };
}
export async function readPath(env: RoomEnv, uid: string, path: string) {
  const sql = database(env);
  if (path === 'publicRooms') {
    const rows =
      await sql`SELECT path,data FROM syncbox_private.documents WHERE path LIKE 'publicRooms/%'`;
    return at(assemble(rows as Array<{ path: string; data: any }>), ['publicRooms']);
  }
  const room = roomFromPath(path);
  const keys = pathSegments(path);
  const loaded = await loadBase(env, room);
  if (!canRead(uid, loaded.root, path)) throw Error('Permission denied');
  if (keys[0] === 'rooms' && logs.has(keys[2])) {
    if (keys.length > 3) {
      const rows =
        await sql`SELECT path,data FROM syncbox_private.documents WHERE path=${keys.slice(0, 4).join('/')}`;
      return at(assemble(rows as Array<{ path: string; data: any }>), keys);
    }
    // Only recent log entries are streamed. The complete imported archive stays
    // in Neon; playback/presence never carries the 14 MB diagnostics snapshot.
    const rows =
      await sql`SELECT path,data FROM syncbox_private.documents WHERE split_part(path,'/',1)='rooms' AND split_part(path,'/',3) IN ('messages','history','activity','diagnostics') AND split_part(path,'/',2)=${room} AND split_part(path,'/',3)=${keys[2]} ORDER BY event_time DESC,path DESC LIMIT 100`;
    return at(assemble(rows as Array<{ path: string; data: any }>), keys);
  }
  return at(loaded.root, keys);
}
// A broadcast uses one consistent authorization snapshot and reads each log
// section once, independent of the number of connected listeners.
export async function roomReader(env: RoomEnv, room: string) {
  const loaded = await loadBase(env, room);
  const sql = database(env);
  const cached = new Map<string, Promise<any>>();
  return {
    canStay: (uid: string) => canRead(uid, loaded.root, `rooms/${room}/members`),
    async read(uid: string, path: string) {
      if (roomFromPath(path) !== room) throw Error('Invalid room scope');
      if (!canRead(uid, loaded.root, path)) throw Error('Permission denied');
      const keys = pathSegments(path);
      if (!logs.has(keys[2])) return at(loaded.root, keys);
      if (!cached.has(path)) cached.set(path, (async () => {
        const rows = keys.length > 3
          ? await sql`SELECT path,data FROM syncbox_private.documents WHERE path=${keys.slice(0,4).join('/')}`
          : await sql`SELECT path,data FROM syncbox_private.documents WHERE split_part(path,'/',1)='rooms' AND split_part(path,'/',3) IN ('messages','history','activity','diagnostics') AND split_part(path,'/',2)=${room} AND split_part(path,'/',3)=${keys[2]} ORDER BY event_time DESC,path DESC LIMIT 100`;
        return at(assemble(rows as Array<{path:string;data:any}>), keys);
      })());
      return cached.get(path)!;
    },
  };
}
export async function mutateRoom(env: RoomEnv, uid: string, changes: Tree, createOnly = false) {
  const paths = Object.keys(changes);
  if (!paths.length) throw Error('Empty update');
  const room = roomFromPath(paths[0]);
  if (paths.some((path) => roomFromPath(path) !== room)) throw Error('Cross-room update');
  if (createOnly && (paths.length !== 1 || !/^rooms\/[A-Z2-9]{6}\/queue\/[^/]+$/.test(paths[0])))
    throw Error('Invalid transaction');
  const logPaths = paths
    .map(pathSegments)
    .filter((keys) => keys[0] === 'rooms' && logs.has(keys[2]))
    .map((keys) => keys.slice(0, 4).join('/'));
  const sql = database(env);
  for (let attempt = 0; attempt < 5; attempt++) {
    const loaded = await loadBase(env, room, logPaths);
    if (createOnly && at(loaded.root, pathSegments(paths[0])) !== null) {
      if (!canRead(uid, loaded.root, paths[0])) throw Error('Permission denied');
      return { committed: false, paths: [] as string[] };
    }
    const now = Date.now();
    const after = applyChanges(uid, loaded.root, changes, now);
    for (const path of paths) {
      const keys = pathSegments(path);
      if (keys[0] === 'rooms' && keys[2] === 'voice' && keys[3]) {
        const voice = at(after, keys.slice(0, 4));
        if (voice) voice._neonRuntime = true;
      }
    }
    const previousMembers = at(loaded.root, ['rooms', room, 'members']) || {};
    let voiceCleanup = false;
    for (const member of Object.keys(previousMembers))
      if (
        !at(after, ['rooms', room, 'members', member]) ||
        at(after, ['rooms', room, 'bans', member])
      ) {
        if (at(after, ['rooms', room, 'voice', member])) {
          put(after, ['rooms', room, 'voice', member], null);
          voiceCleanup = true;
        }
      }
    if (Object.keys(at(after, ['rooms', room, 'queue']) || {}).length > 100)
      throw Error('Queue limit is 100 videos');
    if (Object.keys(at(after, ['rooms', room, 'members']) || {}).length > 200)
      throw Error('Room member limit reached');
    const replacements: Array<{ path: string; data: any }> = [];
    const deletions = new Set<string>();
    const processed = new Set<string>();
    for (const path of paths) {
      const keys = pathSegments(path);
      const length =
        keys[0] !== 'rooms'
          ? 2
          : keys.length === 2
            ? 2
            : logs.has(keys[2])
              ? Math.min(keys.length, 4)
              : 3;
      const storagePath = keys.slice(0, length).join('/');
      if (processed.has(storagePath)) continue;
      processed.add(storagePath);
      const value = at(after, keys.slice(0, length));
      if (value === null) deletions.add(storagePath);
      else if (keys[0] === 'rooms' && logs.has(keys[2]) && length === 3) {
        deletions.add(storagePath);
        for (const [key, data] of Object.entries(value))
          replacements.push({ path: storagePath + '/' + key, data });
      } else replacements.push({ path: storagePath, data: value });
    }
    if (voiceCleanup && !processed.has(`rooms/${room}/voice`)) {
      const value = at(after, ['rooms', room, 'voice']);
      if (value) replacements.push({ path: `rooms/${room}/voice`, data: value });
      else deletions.add(`rooms/${room}/voice`);
    }
    const saved =
      await sql`SELECT syncbox_private.apply_room_documents(${room},${loaded.revision},${JSON.stringify(replacements)}::jsonb,${JSON.stringify([...deletions])}::jsonb) AS applied`;
    if (saved[0]?.applied)
      return { committed: true, paths: voiceCleanup ? [...paths, `rooms/${room}/voice`] : paths };
  }
  throw Error('Room changed concurrently. Please try again.');
}
