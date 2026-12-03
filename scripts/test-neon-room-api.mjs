import { randomBytes, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { neon } from '../worker/node_modules/@neondatabase/serverless/index.mjs';
const endpoint = 'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev';
const target = new URL(process.env.NEON_DATABASE_URL);
if (
  target.hostname.replace('-pooler', '') !==
    'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' ||
  target.pathname !== '/neondb'
)
  throw Error('Unexpected pilot target');
const sql = neon(process.env.NEON_DATABASE_URL);
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const room = 'T' + [...randomBytes(5)].map((byte) => alphabet[byte % alphabet.length]).join('');
const root = 'rooms/' + room;
if ((await sql`SELECT path FROM syncbox_private.documents WHERE path=${root + '/meta'}`).length)
  throw Error('Generated test room collided with an existing room');
const sessions = [],
  sockets = [];
async function call(path, session, body) {
  const r = await fetch(endpoint + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: 'https://hfakeeeeee.github.io',
      ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const value = await r.json();
  return { status: r.status, value };
}
async function write(session, changes, createOnly = false) {
  const r = await call('/api/data', session, { changes, createOnly });
  if (r.status !== 200) throw Error(JSON.stringify({ status: r.status, error: r.value.error }));
  return r.value;
}
async function guest() {
  const r = await call('/api/identity/guest', null, {});
  assert.equal(r.status, 200);
  sessions.push(r.value);
  return r.value;
}
async function stream(session) {
  const ws = new WebSocket(endpoint.replace('https:', 'wss:') + '/api/stream/' + room, [
    'syncbox.v1',
    'session.' + session.token,
  ]);
  sockets.push(ws);
  const values = new Map();
  ws.addEventListener('message', (event) => {
    try {
      const body = JSON.parse(event.data);
      if (body.type === 'value') values.set(body.path, body.value);
    } catch {
      /* pong */
    }
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('WebSocket open timeout')), 15000);
    ws.addEventListener(
      'open',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    ws.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        reject(Error('WebSocket handshake failed'));
      },
      { once: true },
    );
  });
  for (const section of ['members', 'queue', 'messages', 'playback'])
    ws.send(JSON.stringify({ type: 'subscribe', path: root + '/' + section }));
  return {
    ws,
    async wait(section, predicate) {
      const end = Date.now() + 15000;
      while (Date.now() < end) {
        const value = values.get(root + '/' + section);
        if (value && predicate(value)) return value;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error('Realtime update timeout: ' + section);
    },
  };
}
try {
  const owner = await guest(),
    listener = await guest();
  const now = Date.now();
  await write(owner, {
    [root + '/meta']: {
      hostUid: owner.uid,
      name: 'Temporary API test',
      createdAt: now,
      sponsorBlockEnabled: false,
      sponsorCategories: ['sponsor'],
      expiresAt: now + 600000,
      chatEnabled: true,
      allowListenersToAdd: true,
    },
  });
  await write(owner, {
    [root + '/members/' + owner.uid]: {
      uid: owner.uid,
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
      changedBy: owner.uid,
    },
  });
  await write(listener, {
    [root + '/members/' + listener.uid]: {
      uid: listener.uid,
      name: 'Guest',
      role: 'listener',
      online: true,
      joinedAt: now,
    },
  });
  const a = await stream(owner),
    b = await stream(listener);
  await a.wait('members', (value) => value[owner.uid]?.online && value[listener.uid]?.online);
  const video = {
    id: 'abcdefghijk',
    title: 'Test',
    thumbnail: 'x',
    addedBy: owner.uid,
    addedAt: now,
  };
  assert.equal(
    (await write(owner, { [root + '/queue/abcdefghijk']: video }, true)).committed,
    true,
  );
  assert.equal(
    (await write(owner, { [root + '/queue/abcdefghijk']: video }, true)).committed,
    false,
  );
  await b.wait('queue', (value) => !!value.abcdefghijk);
  await write(listener, {
    [root + '/messages/test']: {
      uid: listener.uid,
      name: 'Guest',
      text: 'Realtime hello',
      sentAt: { '.sv': 'timestamp' },
    },
    [root + '/members/' + listener.uid + '/lastChatAt']: { '.sv': 'timestamp' },
  });
  await a.wait('messages', (value) => value.test?.text === 'Realtime hello');
  const denied = await call('/api/data', listener, {
    changes: { [root + '/playback/status']: 'playing' },
  });
  assert.equal(denied.status, 403);
  b.ws.send(JSON.stringify({type:'subscribe',path:root+'/bans'}));
  await write(owner,{[root+'/playback/position']:1});
  await b.wait('playback',value=>value.position===1);
  assert.equal(b.ws.readyState,WebSocket.OPEN,'A denied privileged subscription must not kick a valid listener');
  b.ws.close(1000, 'Test leaving');
  await a.wait('members', (value) => value[listener.uid]?.online === false);
  const rejoined=await stream(listener);
  await rejoined.wait('members',value=>value[listener.uid]?.online===true);
  const closedForBan=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Banned stream did not close')),15000);
    rejoined.ws.addEventListener('close',event=>{clearTimeout(timer);resolve(event.code);},{once:true});
  });
  await write(owner, {
    [root + '/bans/' + listener.uid]: {
      uid: listener.uid,
      name: 'Guest',
      bannedAt: Date.now(),
      bannedBy: owner.uid,
    },
    [root + '/members/' + listener.uid]: null,
  });
  const banned = await call('/api/data?path=' + encodeURIComponent(root + '/messages'), listener);
  assert.equal(banned.status, 403);
  assert.equal(await closedForBan,4003);
  console.log(
    JSON.stringify({
      liveAPI: true,
      webSockets: 2,
      queue: true,
      chat: true,
      roles: true,
      disconnect: true,
      bans: true,
      deniedOptionalSubscriptionSurvived:true,
      actualBanClosesStream:true,
      testRoom: room,
    }),
  );
} finally {
  for (const ws of sockets) ws.close();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const hashes = sessions.map((s) => createHash('sha256').update(s.token).digest('hex'));
  const owned =
    await sql`SELECT data->>'hostUid' AS uid,data->>'name' AS name FROM syncbox_private.documents WHERE path=${root + '/meta'}`;
  if (owned.length && (owned[0].uid !== sessions[0]?.uid || owned[0].name !== 'Temporary API test'))
    throw Error('Cleanup refuses a room not owned by the generated test identity');
  await sql.transaction([
    sql`DELETE FROM syncbox_private.documents WHERE path LIKE ${root + '/%'}`,
    sql`DELETE FROM syncbox_private.room_versions WHERE room_id=${room}`,
    sql`DELETE FROM syncbox_private.sessions WHERE token_hash=ANY(${hashes}::text[])`,
  ]);
  console.log('Removed only generated API-test data and sessions');
}
