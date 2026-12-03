import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { mutateRoom, readPath, database, roomReader } from '../worker/src/room-store';
const env = { NEON_DATABASE_URL: process.env.NEON_DATABASE_URL! };
const sql = database(env);
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const room = 'T' + [...randomBytes(5)].map((byte) => alphabet[byte % alphabet.length]).join('');
const owner = 'test-' + randomUUID(),
  guest = 'test-' + randomUUID();
const root = `rooms/${room}`;
const existing = await sql`SELECT path FROM syncbox_private.documents WHERE path=${root + '/meta'}`;
if (existing.length) throw Error('Test room collision');
try {
  const now = Date.now();
  await mutateRoom(env, owner, {
    [root + '/meta']: {
      hostUid: owner,
      name: 'Temporary migration test',
      createdAt: now,
      sponsorBlockEnabled: false,
      sponsorCategories: ['sponsor'],
      chatEnabled: true,
      allowListenersToAdd: true,
    },
  });
  await mutateRoom(env, owner, {
    [root + '/members/' + owner]: {
      uid: owner,
      name: 'Owner',
      role: 'host',
      online: true,
      joinedAt: now,
    },
    [root + '/playback']: {
      status: 'paused',
      position: 0,
      volume: 80,
      updatedAt: { '.sv': 'timestamp' },
      revision: 0,
      changedBy: owner,
    },
  });
  await mutateRoom(env, guest, {
    [root + '/members/' + guest]: {
      uid: guest,
      name: 'Guest',
      role: 'listener',
      online: true,
      joinedAt: now,
    },
  });
  const reader = await roomReader(env, room);
  assert.equal(reader.canStay(owner), true);
  assert.equal(reader.canStay(guest), true);
  await assert.rejects(() => reader.read(guest, root + '/bans'), /Permission denied/);
  assert.equal(reader.canStay(guest), true, 'Restricted bans list must not evict a valid listener');
  await mutateRoom(env, guest, {[root + '/members/' + guest + '/name']: 'Guest renamed'});
  assert.equal((await reader.read(owner, root + '/members'))[guest].name, 'Guest', 'Broadcast keeps one consistent membership snapshot');
  const nextReader = await roomReader(env, room);
  assert.equal((await nextReader.read(owner, root + '/members'))[guest].name, 'Guest renamed');
  await assert.rejects(
    () => mutateRoom(env, guest, { [root + '/playback/status']: 'playing' }),
    /Permission/,
  );
  const video = (id: string) => ({
    id,
    title: 'Test',
    thumbnail: 'x',
    addedBy: owner,
    addedAt: now,
  });
  await Promise.all(
    ['abcdefghijk', 'lmnopqrstuv'].map((id) =>
      mutateRoom(env, owner, { [root + '/queue/' + id]: video(id) }, true),
    ),
  );
  assert.equal(Object.keys(await readPath(env, owner, root + '/queue')).length, 2);
  const duplicates = await Promise.all(
    [1, 2].map(() =>
      mutateRoom(env, owner, { [root + '/queue/ABCDEFGHIJK']: video('ABCDEFGHIJK') }, true),
    ),
  );
  assert.equal(duplicates.filter((result) => result.committed).length, 1);
  await mutateRoom(env, guest, {
    [root + '/messages/test-chat']: {
      uid: guest,
      name: 'Guest',
      text: 'Xin chào',
      sentAt: { '.sv': 'timestamp' },
    },
    [root + '/members/' + guest + '/lastChatAt']: { '.sv': 'timestamp' },
  });
  assert.equal((await readPath(env, guest, root + '/messages'))['test-chat'].text, 'Xin chào');
  await mutateRoom(env, owner, {
    [root + '/bans/' + guest]: { uid: guest, name: 'Guest', bannedAt: now, bannedBy: owner },
    [root + '/members/' + guest]: null,
  });
  await assert.rejects(() => readPath(env, guest, root + '/messages'), /Permission/);
  await assert.rejects(
    () =>
      mutateRoom(env, guest, {
        [root + '/members/' + guest]: {
          uid: guest,
          name: 'Guest',
          role: 'listener',
          online: true,
          joinedAt: now,
        },
      }),
    /Permission/,
  );
  console.log(
    JSON.stringify({
      roomStoreVerified: true,
      concurrentUpdates: true,
      duplicateAtomicity: true,
      roles: true,
      chat: true,
      bans: true,
      testRoom: room,
    }),
  );
} finally {
  await sql.transaction([
    sql`DELETE FROM syncbox_private.documents WHERE path LIKE ${root + '/%'} OR path=ANY(${['publicRooms/' + room, 'roomExpirations/' + room]}::text[])`,
    sql`DELETE FROM syncbox_private.room_versions WHERE room_id=${room}`,
  ]);
  console.log('Removed only the generated temporary test room');
}
