import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followsLiveEdge, isLiveVideo, LiveClock, timelineEnd, videoMetadata } from './live-playback';

const video = { id: 'zdU2gp85pys', title: 'Live fixture', thumbnail: '', duration: 18720, liveStatus: 'live' as const };
test('live metadata survives queue/history copies without freezing a snapshot duration', () => {
  assert.deepEqual(videoMetadata(video), { ...video, channel: '', duration: 0 });
  assert.equal(videoMetadata({ ...video, liveStatus: 'ended' }).duration, 18720);
});
test('live edge is the default, DVR is explicit, ended streams are finite again', () => {
  assert.equal(followsLiveEdge(video, {}), true);
  assert.equal(followsLiveEdge(video, { liveMode: 'dvr' }), false);
  assert.equal(isLiveVideo({ ...video, liveStatus: undefined }, { liveMode: 'edge' }), true);
  assert.equal(followsLiveEdge({ ...video, liveStatus: 'ended' }, { liveMode: 'edge' }), false);
});
test('timeline grows beyond submit time and never falls back to a live duration snapshot', () => {
  assert.equal(timelineEnd(video, 18720, true), 18720);
  assert.equal(timelineEnd(video, 18780, true), 18780);
  assert.equal(timelineEnd(video, 0, true), 0);
  assert.equal(timelineEnd({ ...video, liveStatus: 'ended' }, 0, false), 18720);
});
test('a frozen IFrame duration continues to move only through the live clock', () => {
  const clock = new LiveClock();
  assert.equal(clock.duration(12680, 12678, 1000), 12680);
  assert.equal(clock.duration(12680, 12685, 11000), 12690);
  assert.equal(clock.duration(12700, 12695, 21000), 12700);
  assert.equal(clock.duration(12700, 12701, 26000), 12705);
  assert.equal(clock.duration(0, 12710, 27000), 12710);
});
test('live head uses the freshly loaded playable position rather than a broadcast/premiere offset', () => {
  const clock = new LiveClock();
  clock.anchor(13220, 1000);
  assert.equal(clock.duration(16820, 13220, 1000), 13222);
  assert.equal(clock.duration(16820, 13230, 11000), 13232);
  assert.equal(clock.duration(16820, 100, 21000), 13242);
});
