import { test, expect } from '@playwright/test';

const endpoint = 'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev';
const videoId = 'M7lc1UVf-VE', roomId = 'TESTAB';

async function fixture(browser, options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const writes = [], sockets = new Set(), pendingInitial = new Map();
  const now = Date.now();
  const uid = options.uid || 'owner';
  const data = {
    meta: { name: 'Player test fixture', hostUid: 'owner', createdAt: now, expiresAt: now + 86400000, sponsorCategories: ['sponsor'], sponsorBlockEnabled: Boolean(options.sponsor), loopMode: 'off' },
    playback: { video: { id: videoId, title: 'Fixture track', duration: options.live ? 10 : 600, channel: 'Fixture', ...(options.live && !options.legacyLive ? { liveStatus: 'live' } : {}) }, status: options.queued ? 'paused' : 'playing', reason: options.queued ? 'queue' : 'control', position: options.live ? 0 : 60, volume: 80, updatedAt: now, revision: 1, changedBy: 'owner' },
    members: { owner: { uid: 'owner', name: 'Owner fixture', role: 'host', joinedAt: now, online: options.ownerOnline !== false }, dj: { uid: 'dj', name: 'DJ fixture', role: 'dj', joinedAt: now, online: true } },
  };
  await page.clock.install();
  await context.addInitScript(({ endpoint, uid, noApi, standard, neverReady, live }) => {
    if (location.origin !== 'http://localhost:5173') return;
    localStorage.setItem('syncbox:neon:pilot-session', JSON.stringify({ uid, endpoint, token: 'a'.repeat(64) }));
    sessionStorage.setItem('syncbox:youtube-embed-mode', 'standard');
    if (standard) sessionStorage.setItem('syncbox:youtube-embed-mode:v2', JSON.stringify({ mode: 'standard', expiresAt: Date.now() + 1800000 }));
    window.fixture = { state: 3, position: 0, loaded: 0, playable: false, blocked: false, instances: [], seeks: [], plays: 0, base: performance.now() };
    const f = window.fixture;
    f.live = live; f.liveStart = performance.now(); f.liveDuration = 18720; f.liveLoads = [];
    if (live) f.position = 18718;
    f.emit = (state, position = f.position) => {
      f.state = state; f.position = position; f.base = performance.now();
      f.instances.at(-1)?.options.events.onStateChange({ data: state });
    };
    if (noApi) return;
    window.YT = {
      PlayerState: { UNSTARTED: -1, CUED: 5, PLAYING: 1, ENDED: 0, BUFFERING: 3 },
      Player: class {
        constructor(id, options) {
          this.options = options;
          this.id = new URL(document.getElementById(id).src).pathname.split('/').at(-1);
          f.instances.push(this);
          if (!neverReady) setTimeout(() => options.events.onReady(), 20);
        }
        getVideoData() { return { video_id: this.id }; }
        getCurrentTime() { return f.position + (f.state === 1 ? (performance.now() - f.base) / 1000 : 0); }
        getDuration() { return f.live ? f.liveDuration : 600; }
        loadVideoById(args) {
          this.id = args.videoId;
          f.liveDuration = 18720 + (performance.now() - f.liveStart) / 1000;
          const position = f.live ? f.liveDuration - 2 : args.startSeconds || 0;
          f.liveLoads.push({ position, startSeconds: args.startSeconds ?? null });
          f.emit(f.playable ? 1 : 3, position);
        }
        getPlayerState() { return f.state; }
        getVideoLoadedFraction() { return f.loaded; }
        getAvailablePlaybackRates() { return [0.5, 1, 1.5, 2]; }
        getPlaybackRate() { return this.rate || 1; }
        setPlaybackRate(rate) { this.rate = rate; }
        setVolume(volume) { this.volume = volume; }
        playVideo() {
          f.plays++;
          if (f.blocked) this.options.events.onAutoplayBlocked();
          else if (f.playable && f.state !== 1) f.emit(1);
        }
        pauseVideo() { f.position = this.getCurrentTime(); f.state = 2; f.base = performance.now(); }
        unMute() {}
        seekTo(position) { f.seeks.push({ position, state: f.state }); f.position = position; f.base = performance.now(); }
        destroy() { this.destroyed = true; }
      },
    };
  }, { endpoint, uid, noApi: options.noApi || false, standard: options.standard || false, neverReady: options.neverReady || false, live: Boolean(options.live) });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://localhost:5173') return route.continue();
    if (url.origin !== endpoint) return route.abort();
    if (url.pathname.startsWith('/api/sponsor/')) return route.fulfill({ json: options.sponsor ? [{ segment: [0, 10], actionType: 'skip', category: 'sponsor', UUID: 'fixture' }] : [] });
    if (url.pathname.startsWith('/api/videos/')) return route.fulfill({ json: options.legacyLive ? { ...data.playback.video, liveStatus: 'live', duration: 0 } : data.playback.video });
    if (url.pathname === '/api/me') return route.fulfill({ json: { uid } });
    if (url.pathname === '/api/data' && route.request().method() === 'GET') {
      let value = data;
      for (const key of (url.searchParams.get('path') || '').split('/').slice(2)) value = value?.[key];
      if (options.missingRoom && url.searchParams.get('path') === `rooms/${roomId}/meta`) value = null;
      return route.fulfill({ json: { value: value ?? null } });
    }
    if (url.pathname === '/api/data') {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: { committed: true } });
    }
    return route.fulfill({ json: [] });
  });
  await context.routeWebSocket('wss://syncbox-neon-pilot.huynguyenquoc-work.workers.dev/**', socket => {
    sockets.add(socket);
    socket.send(JSON.stringify({ type: 'ready', serverTime: Date.now() }));
    socket.onMessage(message => {
      if (message === 'ping') return socket.send('pong');
      const request = JSON.parse(message);
      if (request.type === 'subscribe') {
        const section = request.path.split('/')[2];
        if (options.holdInitialSections?.includes(section)) {
          pendingInitial.set(section, () => socket.send(JSON.stringify({ type: 'value', path: request.path, value: data[section] ?? null })));
        } else if (options.subscriptionDenied && section === 'meta') {
          socket.send(JSON.stringify({ type: 'error', path: request.path, code: 'permission_denied', message: 'Access denied' }));
        } else socket.send(JSON.stringify({ type: 'value', path: request.path, value: data[section] ?? null }));
      }
    });
  });
  const publish = (section, value) => {
    data[section] = value;
    for (const socket of sockets) socket.send(JSON.stringify({ type: 'value', path: `rooms/${roomId}/${section}`, value }));
  };
  const open = async () => {
    await page.goto('/#/room/' + roomId);
    await expect(page.getByText('Player test fixture', { exact: true }).first()).toBeVisible();
    if (!options.noApi) await page.waitForFunction(() => window.fixture.instances.length > 0);
    await page.clock.runFor(100);
  };
  return { context, page, writes, data, publish, open, pendingInitial };
}

test('room stays loading until essential snapshots arrive, without a false missing-room screen', async ({ browser }) => {
  const f = await fixture(browser, { holdInitialSections: ['meta', 'playback', 'queue', 'members'] });
  try {
    await f.page.goto('/#/room/' + roomId);
    await expect.poll(() => f.pendingInitial.size).toBe(4);
    await f.page.clock.runFor(1500);
    await expect(f.page.getByText(`Đang vào phòng ${roomId}…`)).toBeVisible();
    await expect(f.page.getByText('Không thể mở phòng')).toHaveCount(0);
    for (const section of ['meta', 'playback', 'queue']) f.pendingInitial.get(section)();
    await f.page.clock.runFor(1500);
    await expect(f.page.getByText(`Đang vào phòng ${roomId}…`)).toBeVisible();
    await expect(f.page.locator('.room-page')).toHaveCount(0);
    f.pendingInitial.get('members')();
    await expect(f.page.locator('.room-page')).toBeVisible();
    await expect(f.page.getByText('Không thể mở phòng')).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('a confirmed missing room exits loading with its real error', async ({ browser }) => {
  const f = await fixture(browser, { missingRoom: true });
  try {
    await f.page.goto('/#/room/' + roomId);
    await expect(f.page.getByText('Không tìm thấy phòng này.')).toBeVisible();
    await expect(f.page.getByText(`Đang vào phòng ${roomId}…`)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('subscription access rejection exits loading with an access error', async ({ browser }) => {
  const f = await fixture(browser, { subscriptionDenied: true, holdInitialSections: ['members'] });
  try {
    await f.page.goto('/#/room/' + roomId);
    await expect(f.page.getByText('Bạn đã bị đưa khỏi phòng hoặc không còn quyền truy cập.')).toBeVisible();
    await expect(f.page.getByText(`Đang vào phòng ${roomId}…`)).toHaveCount(0);
  } finally { await f.context.close(); }
});

test('buffering with progress preserves player, host and buffer; playing catches up after grace', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
    for (let i = 0; i < 12; i++) {
      await f.page.evaluate(() => { window.fixture.loaded += 0.01; });
      await f.page.clock.runFor(4000);
    }
    expect(await f.page.evaluate(() => ({ seeks: window.fixture.seeks.length, instances: window.fixture.instances.length }))).toEqual({ seeks: 0, instances: 1 });
    await f.page.evaluate(() => window.fixture.emit(1));
    await f.page.clock.runFor(2500);
    expect(await f.page.evaluate(() => window.fixture.seeks.length)).toBe(0);
    await f.page.clock.runFor(4000);
    expect(await f.page.evaluate(() => window.fixture.seeks.length)).toBe(1);
  } finally { await f.context.close(); }
});

test('automatic recovery is bounded and never sends a slow private player to standard', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    await f.page.clock.runFor(125000);
    await expect(f.page.getByText('Không tải được video', { exact: true })).toBeVisible();
    expect(await f.page.evaluate(() => window.fixture.instances.length)).toBe(3);
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
    await f.page.clock.runFor(60000);
    expect(await f.page.evaluate(() => window.fixture.instances.length)).toBe(3);
  } finally { await f.context.close(); }
});

test('same-mode retry and explicit compatibility are separate; local rejection never skips the room', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    const fail = () => f.page.evaluate(() => window.fixture.instances.at(-1).options.events.onError({ data: 150 }));
    await fail();
    await f.page.getByRole('button', { name: 'Tải lại player', exact: true }).click();
    await f.page.clock.runFor(100);
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
    await fail();
    await f.page.getByRole('button', { name: 'Thử chế độ tương thích', exact: true }).click();
    await f.page.clock.runFor(100);
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /www.youtube.com/);
    await fail();
    await f.page.getByRole('button', { name: 'Về chế độ riêng tư', exact: true }).click();
    await f.page.clock.runFor(100);
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
    expect(f.writes.some(write => Object.keys(write.changes || {}).some(path => path.includes('/playback') || path.includes('/queue')))).toBe(false);
  } finally { await f.context.close(); }
});

test('gesture blocking does not trigger recovery or sync seeks', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    await f.page.evaluate(() => {
      window.fixture.blocked = true;
      window.fixture.emit(2);
      window.fixture.instances.at(-1).options.events.onAutoplayBlocked();
    });
    await f.page.clock.runFor(90000);
    expect(await f.page.evaluate(() => ({ seeks: window.fixture.seeks.length, instances: window.fixture.instances.length }))).toEqual({ seeks: 0, instances: 1 });
    await expect(f.page.getByRole('button', { name: 'Bấm để tiếp tục phát' })).toBeVisible();
  } finally { await f.context.close(); }
});

test('explicit room seek/pause/speed still apply while drift correction is deferred', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    f.publish('playback', { ...f.data.playback, position: 150, status: 'paused', revision: 2, playbackRate: 1.5 });
    await expect.poll(() => f.page.evaluate(() => window.fixture.seeks.at(-1)?.position)).toBe(150);
    await expect.poll(() => f.page.evaluate(() => window.fixture.instances.at(-1).rate)).toBe(1.5);
    expect(await f.page.evaluate(() => window.fixture.state)).toBe(2);
  } finally { await f.context.close(); }
});

test('only coordinator starts queued playback, conditional claim is emitted once', async ({ browser }) => {
  const f = await fixture(browser, { queued: true });
  try {
    await f.open();
    await f.page.evaluate(() => { window.fixture.emit(1); window.fixture.emit(1); });
    await expect.poll(() => f.writes.filter(write => write.startPlayback).length).toBe(1);
    expect(f.writes.find(write => write.startPlayback).startPlayback).toEqual({ revision: 1, videoId });
  } finally { await f.context.close(); }
  const dj = await fixture(browser, { queued: true, uid: 'dj' });
  try {
    await dj.open();
    await dj.page.evaluate(() => window.fixture.emit(1));
    await dj.page.clock.runFor(5000);
    expect(dj.writes.some(write => write.startPlayback)).toBe(false);
    await dj.page.evaluate(() => { window.fixture.playable = true; });
    dj.publish('members', { ...dj.data.members, owner: { ...dj.data.members.owner, online: false } });
    await dj.page.clock.runFor(5000);
    await expect.poll(() => dj.writes.filter(write => write.startPlayback).length).toBe(1);
  } finally { await dj.context.close(); }
});

test('disposed player callbacks cannot fail a newly selected video', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    f.publish('playback', { ...f.data.playback, video: { ...f.data.playback.video, id: '2lAo7zQ8Y-0' }, revision: 2 });
    await expect.poll(() => f.page.evaluate(() => window.fixture.instances.length)).toBe(2);
    await f.page.evaluate(() => window.fixture.instances[0].options.events.onError({ data: 150 }));
    await expect(f.page.getByText('Không tải được video', { exact: true })).not.toBeVisible();
  } finally { await f.context.close(); }
});

test('YouTube diagnostics is opt-in and does not create room identities or requests', async ({ browser }) => {
  const f = await fixture(browser);
  const youtubeRequests = [];
  f.page.on('request', request => { if (/youtube/.test(new URL(request.url()).hostname)) youtubeRequests.push(request.url()); });
  try {
    await f.page.goto('/#/diagnostics/youtube');
    await expect(f.page.getByRole('heading', { name: 'Chẩn đoán YouTube' })).toBeVisible();
    expect(youtubeRequests).toHaveLength(0);
    expect(f.writes).toHaveLength(0);
    await f.page.getByRole('button', { name: 'Tải player thử' }).click();
    await f.page.clock.runFor(100);
    await expect(f.page.locator('.youtube-player iframe')).toHaveCount(1);
    await expect(f.page.getByRole('button', { name: 'Phát thử', exact: true })).toBeEnabled();
    expect(f.writes).toHaveLength(0);
    const report = f.page.waitForEvent('download');
    await f.page.getByRole('button', { name: 'Tải báo cáo JSON' }).click();
    const download = await report;
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const contents = Buffer.concat(chunks).toString('utf8');
    expect(JSON.parse(contents).events.length).toBeGreaterThan(0);
    expect(contents).not.toContain('session.');
    expect(contents).not.toContain('videoplayback?');
    expect(contents).not.toContain('Bearer');
    await f.page.screenshot({ path: '.migration/player-test-results/diagnostics-desktop.png' });
    await f.page.setViewportSize({ width: 390, height: 844 });
    expect(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await f.page.screenshot({ path: '.migration/player-test-results/diagnostics-mobile.png', fullPage: true });
  } finally { await f.context.close(); }
});

test('explicit standard mode can automatically return to privacy after a ready timeout', async ({ browser }) => {
  const f = await fixture(browser, { standard: true, neverReady: true });
  try {
    await f.open();
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /www.youtube.com/);
    await f.page.clock.runFor(28000);
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
  } finally { await f.context.close(); }
});

test('SponsorBlock remains an intentional shared seek', async ({ browser }) => {
  const f = await fixture(browser, { sponsor: true });
  try {
    await f.open();
    await f.page.evaluate(() => window.fixture.emit(1, 5));
    await f.page.clock.runFor(1000);
    await expect.poll(() => f.writes.some(write => Object.entries(write.changes || {}).some(([path, value]) => path.endsWith('/reason') && value === 'sponsorblock'))).toBe(true);
  } finally { await f.context.close(); }
});

test('shared IFrame API errors retry without a host-switch loop', async ({ browser }) => {
  const f = await fixture(browser, { noApi: true });
  try {
    await f.open();
    for (let i = 0; i < 5; i++) {
      await f.page.clock.runFor(35000);
      await f.page.waitForTimeout(30);
    }
    await expect(f.page.locator('.youtube-player iframe')).toHaveAttribute('src', /youtube-nocookie/);
    await expect(f.page.getByText('Không tải được video', { exact: true })).toBeVisible();
  } finally { await f.context.close(); }
});

test('repeating the same queued video seeks to zero once before a guarded start', async ({ browser }) => {
  const f = await fixture(browser);
  try {
    await f.open();
    await f.page.evaluate(() => window.fixture.emit(1, 30));
    f.publish('playback', { ...f.data.playback, status: 'paused', reason: 'queue', position: 0, revision: 2 });
    await f.page.clock.runFor(5000);
    await expect.poll(() => f.writes.filter(write => write.startPlayback).length).toBe(1);
    expect(await f.page.evaluate(() => window.fixture.seeks.filter(seek => seek.position === 0).length)).toBe(1);
  } finally { await f.context.close(); }
});

test('live edge keeps moving beyond submit-time duration without clock seeks or auto-advance', async ({ browser }) => {
  const f = await fixture(browser, { live: true });
  try {
    await f.open();
    await f.page.evaluate(() => window.fixture.emit(1, window.fixture.instances.at(-1).getDuration() - 2));
    await f.page.clock.runFor(90000);
    await expect(f.page.getByRole('button', { name: 'Về trực tiếp', exact: true })).toBeVisible();
    expect(Number(await f.page.getByRole('slider', { name: 'Vị trí phát' }).getAttribute('max'))).toBeGreaterThan(18800);
    expect(await f.page.evaluate(() => window.fixture.seeks.every(seek => seek.position > 18000))).toBe(true);
    expect(f.writes.some(write => Object.keys(write.changes || {}).some(path => path.includes('/playback') || path.includes('/queue')))).toBe(false);
    expect(await f.page.locator('.youtube-player iframe').getAttribute('src')).not.toContain('start=');
  } finally { await f.context.close(); }
});

test('live DVR rewind is explicit, and return-to-live targets the current moving edge', async ({ browser }) => {
  const f = await fixture(browser, { live: true });
  try {
    await f.open();
    await f.page.evaluate(() => window.fixture.emit(1, 18718));
    await f.page.getByRole('slider', { name: 'Vị trí phát' }).evaluate(slider => { slider.value = '100'; });
    await f.page.getByRole('slider', { name: 'Vị trí phát' }).dispatchEvent('pointerup');
    await expect.poll(() => f.writes.some(write => write.changes?.[`rooms/${roomId}/playback/liveMode`] === 'dvr')).toBe(true);
    f.publish('playback', { ...f.data.playback, liveMode: 'dvr', position: 100, revision: 2 });
    await expect(f.page.getByRole('button', { name: 'Về trực tiếp', exact: true })).toHaveText('Về trực tiếp');
    await f.page.clock.runFor(20000);
    await f.page.getByRole('button', { name: 'Về trực tiếp', exact: true }).click();
    await expect.poll(() => f.writes.some(write => write.changes?.[`rooms/${roomId}/playback/liveMode`] === 'edge')).toBe(true);
    f.publish('playback', { ...f.data.playback, liveMode: 'edge', position: 0, revision: 3 });
    await expect.poll(() => f.page.evaluate(() => window.fixture.liveLoads.at(-1)?.position > 18730)).toBe(true);
    expect(await f.page.evaluate(() => window.fixture.liveLoads.at(-1)?.startSeconds)).toBe(null);
  } finally { await f.context.close(); }
});

test('a live ENDED event does not skip the room until fresh metadata confirms actual end', async ({ browser }) => {
  const f = await fixture(browser, { live: true });
  try {
    await f.open();
    await f.page.evaluate(() => window.fixture.emit(0, 18720));
    await f.page.clock.runFor(1000);
    expect(f.writes.some(write => Object.keys(write.changes || {}).some(path => path.includes('/playback')))).toBe(false);
    f.data.playback.video = { ...f.data.playback.video, liveStatus: 'ended', duration: 18720 };
    await f.page.clock.runFor(31000);
    await expect.poll(() => f.writes.some(write => Object.hasOwn(write.changes || {}, `rooms/${roomId}/playback`))).toBe(true);
  } finally { await f.context.close(); }
});

test('old queue entries are reclassified as live without changing saved room records', async ({ browser }) => {
  const f = await fixture(browser, { live: true, legacyLive: true });
  try {
    await f.open();
    await expect(f.page.getByRole('button', { name: 'Về trực tiếp', exact: true })).toBeVisible();
    await f.page.evaluate(() => window.fixture.emit(1, 18718));
    await f.page.clock.runFor(40000);
    expect(f.writes.some(write => Object.keys(write.changes || {}).some(path => path.includes('/playback') || path.includes('/queue')))).toBe(false);
  } finally { await f.context.close(); }
});
