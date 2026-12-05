import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

// Optional real-network integration check. Start dev:neon at localhost:5173
// first. It opens only the opt-in diagnostics page and never joins a room.
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {}),
});
const video = process.argv[2] || 'M7lc1UVf-VE';
const live = process.argv.includes('--live');
const report = { checkedAt: new Date().toISOString(), network: 'execution host; not the company network', hosts: [], state: null, position: null, durationStart: null, durationEnd: null };
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const hosts = new Set();
  let youtubeDetails = null;
  page.on('request', request => hosts.add(new URL(request.url()).hostname));
  page.on('response', async response => {
    if (!response.url().includes('/youtubei/v1/player')) return;
    try {
      const data = await response.json();
      youtubeDetails = {
        title: data.videoDetails?.title, isLive: data.videoDetails?.isLive,
        isLiveContent: data.videoDetails?.isLiveContent, lengthSeconds: data.videoDetails?.lengthSeconds,
        broadcast: data.microformat?.playerMicroformatRenderer?.liveBroadcastDetails,
        playability: data.playabilityStatus?.status,
      };
    } catch { /* Some responses are discarded by the player. */ }
  });
  await page.goto('http://localhost:5173/#/diagnostics/youtube');
  await page.getByLabel('Video ID hoặc liên kết').fill(video);
  if (live) await page.getByLabel('Kiểm tra livestream').check();
  await page.getByRole('button', { name: 'Tải player thử' }).click();
  await page.getByRole('button', { name: 'Phát thử', exact: true }).waitFor({ state: 'visible' });
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === 'Phát thử')?.disabled, undefined, { timeout: 45000 });
  await page.getByRole('button', { name: 'Phát thử', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.yd-metrics dd')][0]?.textContent === 'Đang phát', undefined, { timeout: 45000 });
  report.durationStart = await page.locator('.yd-metrics dd').nth(3).textContent();
  await page.waitForTimeout(10000);
  const metrics = await page.locator('.yd-metrics dd').allTextContents();
  report.state = metrics[0]; report.position = metrics[1]; report.durationEnd = metrics[3]; report.hosts = [...hosts];
  if (live) {
    await page.getByRole('button', { name: 'Về trực tiếp', exact: true }).click();
    await page.waitForTimeout(5000);
    report.afterGoLive = await page.locator('.yd-metrics dd').allTextContents();
  }
  report.youtubeDetails = youtubeDetails;
  const frame = page.frames().find(frame => frame.url().includes('/embed/'));
  if (frame) report.mediaWindow = await frame.evaluate(() => {
    const media = document.querySelector('video');
    if (!media) return null;
    const player = document.querySelector('#movie_player');
    const details = player?.getVideoData?.();
    const badge = document.querySelector('.ytp-live-badge');
    return { position: media.currentTime, duration: Number.isFinite(media.duration) ? media.duration : 'infinite', liveDetails: { isLive: details?.isLive, isLiveContent: details?.isLiveContent, title: details?.title }, badge: badge ? { text: badge.textContent, disabled: badge.disabled, class: badge.className } : null, seekable: Array.from({ length: media.seekable.length }, (_, index) => ({ start: media.seekable.start(index), end: media.seekable.end(index) })) };
  }).catch(() => null);
  if (live && frame) {
    const badge = frame.locator('.ytp-live-badge').first();
    if (await badge.count()) {
      await badge.click({ force: true, timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(3000);
      report.afterNativeLive = await frame.evaluate(() => ({ position: document.querySelector('video')?.currentTime, badge: document.querySelector('.ytp-live-badge')?.className })).catch(() => null);
    }
  }
  if (hosts.has('syncbox-neon-pilot.huynguyenquoc-work.workers.dev')) throw Error('Diagnostics unexpectedly contacted room backend');
  await mkdir('.migration', { recursive: true });
  await page.screenshot({ path: '.migration/player-real-network.png', fullPage: true });
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải báo cáo JSON' }).click();
  await (await downloaded).saveAs('.migration/player-real-diagnostics.json');
  await writeFile('.migration/player-real-network.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await context.close();
} finally { await browser.close(); }
