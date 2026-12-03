import { chromium, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { neon } from '../worker/node_modules/@neondatabase/serverless/index.mjs';
const target = new URL(process.env.NEON_DATABASE_URL);
if (
  target.hostname.replace('-pooler', '') !==
  'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech'
)
  throw Error('Unexpected test target');
const sql = neon(process.env.NEON_DATABASE_URL);
const base = process.env.NEON_TEST_BASE || 'http://localhost:5173';
if (
  ![
    'http://localhost:5173',
    'https://hfakeeeeee.github.io/syncbox-neon-pilot/',
    'https://hfakeeeeee.github.io/youtube-streaming/',
  ].includes(base)
)
  throw Error('Unexpected browser test origin');
const media = process.env.NEON_TEST_MEDIA === '1';
const injectReadFailure = process.env.NEON_TEST_READ_FAILURE === '1';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  ...(media
    ? {
        args: [
          '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream',
          '--autoplay-policy=no-user-gesture-required',
        ],
      }
    : {}),
});
const contexts = [],
  sessions = [],
  firebaseRequests = [];
let room;
try {
  const owner = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      ...(media ? { permissions: ['microphone'] } : {}),
    }),
    guest = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      ...(media ? { permissions: ['microphone'] } : {}),
    });
  contexts.push(owner, guest);
  for (const context of contexts) {
    if (injectReadFailure) await context.addInitScript(() => {
      const NativeSocket = window.WebSocket;
      window.__syncboxTestSockets = [];
      window.WebSocket = class extends NativeSocket {
        constructor(...args) { super(...args); window.__syncboxTestSockets.push(this); }
      };
    });
    context.on('request', (request) => {
      if (
        /firebasedatabase\.app|firebaseio\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseappcheck\.googleapis\.com/.test(
          request.url(),
        )
      )
        firebaseRequests.push(new URL(request.url()).hostname);
    });
    // This verifies room/queue UI over the real Neon API, independent of the
    // production YouTube key. Media playback itself is a separate live check.
    if (!media)
      await context.route('**/api/videos/dQw4w9WgXcQ', (route) =>
        route.fulfill({
          json: {
            id: 'dQw4w9WgXcQ',
            title: 'Pilot queue smoke',
            channel: 'Test',
            thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
            duration: 200,
          },
        }),
      );
  }
  const a = await owner.newPage(),
    b = await guest.newPage();
  await a.goto(base, { waitUntil: 'domcontentloaded' });
  await a.locator('#entry-name').fill('Browser Owner');
  await a.locator('#entry-room-name').fill('Temporary browser migration test');
  await a.getByRole('button', { name: 'Tạo phòng mới', exact: true }).click();
  await a.waitForURL(/#\/room\/[A-Z2-9]{6}$/, { timeout: 30000 });
  room = a.url().split('/').at(-1);
  await a.getByRole('button', { name: 'Mở thành viên và trò chuyện thoại' }).click();
  await expect(a.getByRole('heading', { name: /^OWNER/ })).toBeVisible({ timeout: 30000 });
  if (injectReadFailure) {
    await a.evaluate((id) => {
      const socket = window.__syncboxTestSockets.find(s => s.url.endsWith('/api/stream/' + id) && s.readyState === 1);
      if (!socket) throw Error('Missing active test socket');
      socket.dispatchEvent(new MessageEvent('message', {data:JSON.stringify({type:'error',path:'rooms/'+id+'/members',code:'temporary',message:'Injected temporary database timeout'})}));
    }, room);
    await expect(a.getByText('Không thể mở phòng', {exact:true})).toHaveCount(0);
    await a.evaluate(id => {
      window.__syncboxTestSockets.find(s => s.url.endsWith('/api/stream/'+id) && s.readyState===1).close(4000,'Simulated temporary transport failure');
    }, room);
    await expect.poll(() => a.evaluate(id => window.__syncboxTestSockets.filter(s => s.url.endsWith('/api/stream/'+id)).length,room), {timeout:20000}).toBeGreaterThan(1);
    await expect(a.getByRole('heading', {name:/^OWNER/})).toBeVisible();
  }
  await b.goto(base, { waitUntil: 'domcontentloaded' });
  await b.getByRole('button', { name: 'Tham gia', exact: true }).click();
  await b.locator('#entry-name').fill('Browser Guest');
  await b.locator('#entry-room-code').fill(room);
  await b.getByRole('button', { name: 'Tham gia phòng', exact: true }).click();
  await b.waitForURL(/#\/room\//, { timeout: 30000 });
  await expect(a.getByText('Browser Guest', { exact: true }).first()).toBeVisible({
    timeout: 20000,
  });
  await a.keyboard.press('Escape');
  await a
    .getByPlaceholder('Tìm bài hoặc dán liên kết')
    .fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await a.getByPlaceholder('Tìm bài hoặc dán liên kết').press('Enter');
  await expect(
    b
      .getByText(media ? /Never Gonna Give You Up/i : 'Pilot queue smoke', { exact: !media })
      .first(),
  ).toBeVisible({
    timeout: 30000,
  });
  await a.getByRole('button', { name: /^Trò chuyện/ }).click();
  await b.getByRole('button', { name: /^Trò chuyện/ }).click();
  await b.getByPlaceholder('Nhắn cho mọi người…').fill('Browser realtime hello');
  await b.getByPlaceholder('Nhắn cho mọi người…').press('Enter');
  await expect(a.getByText('Browser realtime hello', { exact: true })).toBeVisible({
    timeout: 20000,
  });
  for (const context of contexts) {
    const page = context.pages()[0];
    const saved = await page.evaluate(() => localStorage.getItem('syncbox:neon:pilot-session'));
    if (saved) sessions.push(JSON.parse(saved));
  }
  await a.reload({ waitUntil: 'domcontentloaded' });
  await a.getByRole('button', { name: 'Mở thành viên và trò chuyện thoại' }).click();
  await expect(a.getByRole('heading', { name: /^OWNER/ })).toBeVisible({ timeout: 30000 });
  if (media) {
    await b.getByRole('button', { name: 'Mở thành viên và trò chuyện thoại' }).click();
    await a.locator('.voice-join').click();
    await expect(a.getByText('Voice đã kết nối', { exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    await b.locator('.voice-join').click();
    await expect(b.getByText('Voice đã kết nối', { exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect
      .poll(
        async () => {
          const rows =
            await sql`SELECT data FROM syncbox_private.documents WHERE path=${'rooms/' + room + '/voice'}`;
          return Object.values(rows[0]?.data || {}).filter((value) => value._neonRuntime === true)
            .length;
        },
        { timeout: 30000 },
      )
      .toBe(2);
  }
  assertNoFirebase();
  console.log(
    JSON.stringify({
      browserSmoke: true,
      browsers: 2,
      owner: true,
      reload: true,
      queue: true,
      chat: true,
      firebaseRequests: 0,
      mediaMetadataMocked: !media,
      ...(injectReadFailure ? {temporaryReadErrorSurvived:true,transportReconnectSurvived:true}:{}),
      ...(media ? { liveVoiceParticipants: 2 } : {}),
      room,
    }),
  );
  function assertNoFirebase() {
    if (firebaseRequests.length)
      throw Error('Unexpected Firebase network request: ' + firebaseRequests.join(','));
  }
} catch (error) {
  for (const context of contexts) {
    const page = context.pages()[0];
    if (page) {
      const saved = await page
        .evaluate(() => localStorage.getItem('syncbox:neon:pilot-session'))
        .catch(() => null);
      if (saved) sessions.push(JSON.parse(saved));
      console.log(
        JSON.stringify({
          url: page.url(),
          alerts: await page
            .locator('[role=alert],.form-error')
            .allTextContents()
            .catch(() => []),
        }),
      );
    }
  }
  throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  if (room && /^[A-Z2-9]{6}$/.test(room)) {
    const root = 'rooms/' + room;
    const owned =
      await sql`SELECT data->>'hostUid' AS uid,data->>'name' AS name FROM syncbox_private.documents WHERE path=${root + '/meta'}`;
    if (
      owned.length &&
      (!sessions.some((session) => session.uid === owned[0].uid) ||
        owned[0].name !== 'Temporary browser migration test')
    )
      throw Error('Cleanup refuses a room not owned by the generated test identity');
    await sql.transaction([
      sql`DELETE FROM syncbox_private.documents WHERE path LIKE ${root + '/%'} OR path=ANY(${['publicRooms/' + room, 'roomExpirations/' + room]}::text[])`,
      sql`DELETE FROM syncbox_private.room_versions WHERE room_id=${room}`,
    ]);
  }
  const hashes = sessions.map((s) => createHash('sha256').update(s.token).digest('hex'));
  if (hashes.length)
    await sql`DELETE FROM syncbox_private.sessions WHERE token_hash=ANY(${hashes}::text[])`;
  console.log('Cleaned generated browser-test room and guest sessions');
}
