import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

// Optional real-network integration check. Start dev:neon at localhost:5173
// first. It opens only the opt-in diagnostics page and never joins a room.
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {}),
});
const report = { checkedAt: new Date().toISOString(), network: 'execution host; not the company network', hosts: [], state: null, position: null };
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const hosts = new Set();
  page.on('request', request => hosts.add(new URL(request.url()).hostname));
  await page.goto('http://localhost:5173/#/diagnostics/youtube');
  await page.getByRole('button', { name: 'Tải player thử' }).click();
  await page.getByRole('button', { name: 'Phát thử', exact: true }).waitFor({ state: 'visible' });
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(button => button.textContent === 'Phát thử')?.disabled, undefined, { timeout: 45000 });
  await page.getByRole('button', { name: 'Phát thử', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.yd-metrics dd')][0]?.textContent === 'Đang phát', undefined, { timeout: 45000 });
  await page.waitForTimeout(10000);
  const metrics = await page.locator('.yd-metrics dd').allTextContents();
  report.state = metrics[0]; report.position = metrics[1]; report.hosts = [...hosts];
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
