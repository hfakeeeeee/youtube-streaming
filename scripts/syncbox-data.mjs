import { createHash } from 'node:crypto';

export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
export const checksum = value => createHash('sha256').update(value).digest('hex');
export function decodeExport(snapshot) {
  if (snapshot.project !== 'syncbox-f1d41' || snapshot.database !== 'https://syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app') throw new Error('Unexpected Firebase source');
  if (typeof snapshot.raw !== 'string' || checksum(snapshot.raw) !== snapshot.sha256) throw new Error('Corrupt Firebase snapshot');
  const root = JSON.parse(snapshot.raw) || {};
  if (Object.keys(root).some(key => !['rooms', 'publicRooms', 'roomExpirations'].includes(key))) throw new Error('Unknown source root');
  return root;
}
export function documents(root) {
  const rows = [];
  for (const group of ['rooms', 'publicRooms', 'roomExpirations']) {
    for (const [id, data] of Object.entries(root[group] || {})) {
      if (!/^[A-Z2-9]{6}$/.test(id)) throw new Error('Invalid room ID');
      if (group !== 'rooms') rows.push({ path: group + '/' + id, data });
      else {
        for (const [section, value] of Object.entries(data)) {
          if (!/^[A-Za-z]+$/.test(section)) throw new Error('Invalid room section');
          // Keep large diagnostic logs as separate rows instead of sending them
          // with every playback or presence read. Nothing is discarded.
          if (['diagnostics', 'activity', 'history', 'messages'].includes(section)) {
            for (const [key, entry] of Object.entries(value)) rows.push({ path: `rooms/${id}/${section}/${key}`, data: entry });
          } else rows.push({ path: `rooms/${id}/${section}`, data: value });
        }
      }
    }
  }
  if (new Set(rows.map(row => row.path)).size !== rows.length) throw new Error('Duplicate document path');
  return rows;
}
export function reconstruct(rows) {
  const root = {};
  for (const { path, data } of rows) {
    const keys = path.split('/');
    let target = root;
    for (const key of keys.slice(0, -1)) target = target[key] ||= {};
    target[keys.at(-1)] = data;
  }
  return root;
}
