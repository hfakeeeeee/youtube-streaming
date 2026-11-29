import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, checksum, decodeExport, documents, reconstruct } from './syncbox-data.mjs';
test('preserves owner IDs, Vietnamese, queue, timestamps, nested arrays and every diagnostic', () => {
  const root = { rooms: { ABC234: { meta: { hostUid: 'old-firebase-owner', name: 'Phòng nhạc', sponsorCategories: ['sponsor'] }, queue: { item: { duration: 12.125 } }, diagnostics: { '-key': { createdAt: 1795950000000, online: false } } } }, publicRooms: { ABC234: { ownerUid: 'old-firebase-owner' } }, roomExpirations: { ABC234: 1795950000000 } };
  assert.equal(canonical(reconstruct(documents(root))), canonical(root));
  assert.equal(documents(root).some(row => row.path === 'rooms/ABC234/diagnostics/-key'), true);
});
test('checks source identity and checksum before decoding', () => {
  const raw = JSON.stringify({ rooms: {} });
  const snapshot = { project: 'syncbox-f1d41', database: 'https://syncbox-f1d41-default-rtdb.asia-southeast1.firebasedatabase.app', raw, sha256: checksum(raw) };
  assert.deepEqual(decodeExport(snapshot), { rooms: {} });
  assert.throws(() => decodeExport({ ...snapshot, raw: raw + ' ' }), /Corrupt/);
  assert.throws(() => decodeExport({ ...snapshot, project: 'trackly-f0f3c' }), /Unexpected/);
  assert.throws(() => documents({ rooms: { '../escape': {} } }), /Invalid/);
});
