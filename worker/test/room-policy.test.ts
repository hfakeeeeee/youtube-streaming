import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChanges, canRead, pathSegments } from '../src/room-policy';
const time = 1800000000000;
function fixture() {
  return {
    rooms: {
      ABC234: {
        meta: {
          hostUid: 'owner',
          name: 'Room',
          createdAt: time,
          sponsorBlockEnabled: false,
          sponsorCategories: ['sponsor'],
          coHosts: { cohost: true },
          chatEnabled: true,
          allowListenersToAdd: true,
        },
        members: Object.fromEntries(
          ['owner', 'cohost', 'dj', 'listener'].map((uid) => [
            uid,
            {
              uid,
              name: uid,
              role: uid === 'owner' ? 'host' : uid === 'dj' ? 'dj' : 'listener',
              online: true,
              joinedAt: time,
            },
          ]),
        ),
        playback: {
          status: 'paused',
          position: 0,
          volume: 80,
          updatedAt: time,
          revision: 0,
          changedBy: 'owner',
        },
        queue: {
          abcdefghijk: {
            id: 'abcdefghijk',
            title: 'Track',
            thumbnail: 'x',
            addedBy: 'owner',
            addedAt: time,
          },
        },
        voice: {
          owner: {
            uid: 'owner',
            name: 'owner',
            sessionId: 'session',
            trackName: 'track',
            joinedAt: time,
            muted: false,
          },
        },
      },
    },
  };
}
test('room data reads require membership and reject banned stale members', () => {
  const root: any = fixture();
  assert.equal(canRead('outsider', root, 'rooms/ABC234/meta'), true);
  assert.equal(canRead('outsider', root, 'rooms/ABC234/playback'), false);
  assert.equal(canRead('listener', root, 'rooms/ABC234/playback'), true);
  root.rooms.ABC234.bans = { listener: { uid: 'listener' } };
  assert.equal(canRead('listener', root, 'rooms/ABC234/playback'), false);
});

test('live metadata and edge/DVR controls keep existing room authorization', () => {
  const changes = {
    'rooms/ABC234/playback/liveMode': 'edge',
    'rooms/ABC234/playback/video': { id: 'zdU2gp85pys', title: 'Live', thumbnail: 'x', duration: 0, liveStatus: 'live' },
  };
  const result = applyChanges('owner', fixture(), changes, time);
  assert.equal(result.rooms.ABC234.playback.video.liveStatus, 'live');
  assert.equal(applyChanges('dj', result, { 'rooms/ABC234/playback/liveMode': 'dvr' }, time).rooms.ABC234.playback.liveMode, 'dvr');
  assert.throws(() => applyChanges('listener', fixture(), changes, time), /denied/i);
});
test('owner/cohost/DJ can control playback, listener cannot; invalid values are rejected', () => {
  for (const uid of ['owner', 'cohost', 'dj'])
    assert.equal(
      applyChanges(uid, fixture(), { 'rooms/ABC234/playback/position': 30 }, time).rooms.ABC234
        .playback.position,
      30,
    );
  assert.throws(
    () => applyChanges('listener', fixture(), { 'rooms/ABC234/playback/position': 30 }, time),
    /Permission/,
  );
  assert.throws(
    () => applyChanges('owner', fixture(), { 'rooms/ABC234/playback/volume': 101 }, time),
    /validation/,
  );
});
test('listener cannot self-escalate, spoof messages or overwrite an existing queue entry', () => {
  assert.throws(
    () => applyChanges('listener', fixture(), { 'rooms/ABC234/members/listener/role': 'dj' }, time),
    /Permission/,
  );
  assert.throws(
    () =>
      applyChanges(
        'listener',
        fixture(),
        {
          'rooms/ABC234/messages/id': { uid: 'owner', name: 'owner', text: 'spoof', sentAt: time },
        },
        time,
      ),
    /Permission/,
  );
  assert.throws(
    () =>
      applyChanges(
        'listener',
        fixture(),
        { 'rooms/ABC234/queue/abcdefghijk/title': 'replace' },
        time,
      ),
    /Permission/,
  );
  assert.doesNotThrow(() =>
    applyChanges(
      'listener',
      fixture(),
      {
        'rooms/ABC234/queue/lmnopqrstuv': {
          id: 'lmnopqrstuv',
          title: 'New',
          thumbnail: 'x',
          addedBy: 'listener',
          addedAt: time,
        },
      },
      time,
    ),
  );
});
test('cohost cannot demote/kick owner or another cohost or transfer ownership', () => {
  assert.throws(
    () => applyChanges('cohost', fixture(), { 'rooms/ABC234/members/owner': null }, time),
    /Permission/,
  );
  assert.throws(
    () => applyChanges('cohost', fixture(), { 'rooms/ABC234/meta/hostUid': 'cohost' }, time),
    /Permission/,
  );
  assert.doesNotThrow(() =>
    applyChanges(
      'owner',
      fixture(),
      { 'rooms/ABC234/meta/hostUid': 'dj', 'rooms/ABC234/meta/coHosts/owner': true },
      time,
    ),
  );
  assert.throws(
    () => applyChanges('owner', fixture(), { 'rooms/ABC234/meta/hostUid': 'outsider' }, time),
    /member/,
  );
});
test('settings and timestamps see the atomic merged state; chat throttle cannot be cleared', () => {
  const root: any = fixture();
  root.rooms.ABC234.members.listener.lastChatAt = time - 500;
  const after = applyChanges(
    'cohost',
    root,
    { 'rooms/ABC234/meta/name': 'Changed', 'rooms/ABC234/meta/chatEnabled': false },
    time,
  );
  assert.equal(after.rooms.ABC234.meta.hostUid, 'owner');
  assert.throws(
    () =>
      applyChanges(
        'listener',
        root,
        {
          'rooms/ABC234/messages/new': {
            uid: 'listener',
            name: 'listener',
            text: 'too fast',
            sentAt: { '.sv': 'timestamp' },
          },
        },
        time,
      ),
    /Permission/,
  );
  const retained = applyChanges(
    'listener',
    root,
    { 'rooms/ABC234/members/listener/lastChatAt': null },
    time,
  );
  assert.equal(retained.rooms.ABC234.members.listener.lastChatAt, time - 500);
  const valid = applyChanges(
    'listener',
    root,
    {
      'rooms/ABC234/messages/new': {
        uid: 'listener',
        name: 'listener',
        text: 'later',
        sentAt: { '.sv': 'timestamp' },
      },
      'rooms/ABC234/members/listener/lastChatAt': { '.sv': 'timestamp' },
    },
    time + 2000,
  );
  assert.equal(valid.rooms.ABC234.messages.new.sentAt, time + 2000);
});
test('malformed/prototype paths, cross-room and overlapping updates cannot escape scope', () => {
  for (const path of [
    'rooms/ABC234/__proto__/polluted',
    'rooms/ABC234/meta/constructor',
    'rooms//meta',
  ])
    assert.throws(() => pathSegments(path));
  assert.throws(
    () =>
      applyChanges(
        'owner',
        fixture(),
        { 'rooms/ABC234/meta/name': 'A', 'rooms/XYZ234/meta/name': 'B' },
        time,
      ),
    /one room/,
  );
  assert.throws(
    () =>
      applyChanges(
        'owner',
        fixture(),
        { 'rooms/ABC234/meta': {}, 'rooms/ABC234/meta/name': 'B' },
        time,
      ),
    /Overlapping/,
  );
});
test('new voice sessions preserve existing moderator mute and public listings cannot claim another owner', () => {
  const root: any = fixture();
  root.rooms.ABC234.voice.owner.forcedMuted = true;
  const voice = {
    uid: 'owner',
    name: 'owner',
    sessionId: 'new-session',
    trackName: 'new-track',
    joinedAt: time,
    muted: true,
  };
  const after = applyChanges('owner', root, { 'rooms/ABC234/voice/owner': voice }, time);
  assert.equal(after.rooms.ABC234.voice.owner.forcedMuted, true);
  assert.throws(
    () =>
      applyChanges(
        'cohost',
        root,
        { 'publicRooms/ABC234': { name: 'Room', ownerUid: 'cohost', updatedAt: time } },
        time,
      ),
    /owner must match/,
  );
});
