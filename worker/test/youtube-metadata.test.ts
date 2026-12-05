import { test } from 'node:test';
import assert from 'node:assert/strict';
import { durationToSeconds, videoFromItem, type YouTubeItem } from '../src/youtube-metadata';
import { video, type Env } from '../src/index';

const item: YouTubeItem = { id: 'zdU2gp85pys', snippet: { title: 'Fixture', channelTitle: 'Fixture', thumbnails: {}, liveBroadcastContent: 'live' }, contentDetails: { duration: 'PT5H12M' }, liveStreamingDetails: { actualStartTime: '2026-12-05T00:00:00Z' } };
test('live, upcoming and archived metadata are distinct; duration handles multi-day streams', () => {
  assert.equal(videoFromItem(item)?.liveStatus, 'live');
  assert.equal(videoFromItem(item)?.duration, 0);
  const upcoming = { ...item, snippet: { ...item.snippet, liveBroadcastContent: 'upcoming' }, liveStreamingDetails: {} };
  assert.equal(videoFromItem(upcoming)?.liveStatus, 'upcoming');
  const ended = { ...item, liveStreamingDetails: { ...item.liveStreamingDetails, actualEndTime: '2026-12-05T06:00:00Z' } };
  assert.equal(videoFromItem(ended)?.liveStatus, 'ended');
  assert.equal(videoFromItem(ended)?.duration, 18720);
  assert.equal(durationToSeconds('P1DT5H12M'), 105120);
  assert.equal(durationToSeconds('P0D'), 0);
  assert.equal(durationToSeconds('PT1M2S'), 62);
});
test('active live video metadata requests live details and has a short cache lifetime', async context => {
  context.mock.method(globalThis, 'fetch', async (input: string | Request | URL) => {
    const url = new URL(String(input));
    assert.ok(url.searchParams.get('part')?.includes('liveStreamingDetails'));
    return Response.json({ items: [item] });
  });
  const env = { YOUTUBE_API_KEY: 'test-only', ALLOWED_ORIGINS: 'http://localhost:5173' } as Env;
  const response = await video(new Request('http://localhost/api/videos/zdU2gp85pys'), env, 'zdU2gp85pys');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=15');
  assert.equal((await response.json() as { liveStatus: string }).liveStatus, 'live');
});
