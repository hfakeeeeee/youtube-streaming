import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerResilience, readEmbedPreference, EMBED_PREFERENCE_KEY } from './player-resilience';
import { canStartQueuedPlayback } from './playback-start';

test('a stalled buffering player never receives periodic drift correction', () => {
  const guard = new PlayerResilience();
  for (let now = 0; now <= 60000; now += 500) {
    guard.observe({ state: 3, position: 0, loaded: 0 }, now);
    assert.equal(guard.shouldCorrect(now / 1000, now, false), false);
  }
});
test('a playing client gets grace, sustained-drift detection and an asynchronous seek cooldown', () => {
  const guard = new PlayerResilience();
  const corrections: number[] = [];
  for (let now = 0; now <= 20000; now += 500) {
    guard.observe({ state: 1, position: now / 1000, loaded: 0.5 }, now);
    if (guard.shouldCorrect(10, now, false)) corrections.push(now);
  }
  assert.deepEqual(corrections, [5000, 13000]);
  guard.deferSync(21000);
  assert.equal(guard.shouldCorrect(30, 22000, false), false);
  assert.equal(guard.shouldCorrect(30, 25000, true), false);
});
test('small buffer increments count as progress even if each individual sample is tiny', () => {
  const guard = new PlayerResilience();
  for (let now = 0; now <= 60000; now += 500) guard.observe({ state: 3, position: 0, loaded: now / 10000000 }, now);
  assert.ok(60000 - guard.lastProgressAt < 30000);
});
test('retry budget survives remounts and brief PLAYING events', () => {
  const guard = new PlayerResilience();
  assert.equal(guard.retry('private', 0), 1500);
  guard.beginAttempt(1500);
  guard.observe({ state: 1, position: 1, loaded: 0.1 }, 1600);
  guard.observe({ state: 3, position: 1, loaded: 0.1 }, 1800);
  assert.equal(guard.retry('private', 4000), null);
  assert.equal(guard.retry('private', 6000), 4000);
  guard.beginAttempt(10000);
  assert.equal(guard.retry('private', 12000), null);
  assert.equal(guard.exhausted, true);
});
test('only sustained playback restores the automatic retry budget', () => {
  const guard = new PlayerResilience();
  guard.retry('private', 0); guard.retry('private', 6000); guard.retry('private', 12000);
  for (let now = 13000; now <= 45000; now += 500) guard.observe({ state: 1, position: now / 1000, loaded: 0.5 }, now);
  assert.equal(guard.exhausted, false);
  assert.equal(guard.retry('private', 46000), 1500);
});
test('legacy/expired mode preference defaults to privacy; explicit compatibility expires', () => {
  assert.equal(readEmbedPreference({ getItem: key => key === 'syncbox:youtube-embed-mode' ? 'standard' : null }, 1000), 'private');
  assert.equal(readEmbedPreference({ getItem: () => 'invalid' }, 1000), 'private');
  assert.equal(readEmbedPreference({ getItem: () => JSON.stringify({ mode: 'standard', expiresAt: 500 }) }, 1000), 'private');
  assert.equal(readEmbedPreference({ getItem: key => key === EMBED_PREFERENCE_KEY ? JSON.stringify({ mode: 'standard', expiresAt: 2000 }) : null }, 1000), 'standard');
});
test('conditional startup accepts one matching queued revision, rejects repeats and stale tracks', () => {
  const playback = { status: 'paused', reason: 'queue', revision: 123, video: { id: 'M7lc1UVf-VE' } };
  const expected = { revision: 123, videoId: 'M7lc1UVf-VE' };
  assert.equal(canStartQueuedPlayback(playback, expected), true);
  assert.equal(canStartQueuedPlayback({ ...playback, status: 'playing' }, expected), false);
  assert.equal(canStartQueuedPlayback({ ...playback, revision: 124 }, expected), false);
  assert.equal(canStartQueuedPlayback({ ...playback, video: { id: 'other' } }, expected), false);
  assert.equal(canStartQueuedPlayback(null, expected), false);
});
