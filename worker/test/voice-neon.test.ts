import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voice } from '../src/index';
const env = {
  ALLOWED_ORIGINS: 'https://hfakeeeeee.github.io',
  NEON_DATABASE_URL: 'server-only',
  CLOUDFLARE_REALTIME_APP_ID: 'test-app',
  CLOUDFLARE_REALTIME_APP_SECRET: 'test-secret',
};
test('Neon voice requires verified room membership before calling SFU', async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    return Response.json({ sessionId: 'test-session' });
  };
  try {
    await assert.rejects(
      () =>
        voice(
          new Request('https://pilot/api/voice/session', {
            method: 'POST',
            body: JSON.stringify({ roomId: 'ABC234' }),
          }),
          env,
          '/api/voice/session',
          {
            authenticateRoomMember: async () => {
              throw Error('VOICE_UNAUTHORIZED');
            },
            voicePresence: async () => null,
          },
        ),
      /VOICE_UNAUTHORIZED/,
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});
test('Neon voice session capability remains bound to verified UID and rejects a mismatched session', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls++;
    assert.equal(String(input), 'https://rtc.live.cloudflare.com/v1/apps/test-app/sessions/new');
    return Response.json({ sessionId: 'test-session' });
  };
  const identity = {
    authenticateRoomMember: async () => ({ uid: 'verified-neon-owner', token: 'server-identity' }),
    voicePresence: async () => null,
  };
  try {
    const result = (await voice(
      new Request('https://pilot/api/voice/session', {
        method: 'POST',
        body: JSON.stringify({ roomId: 'ABC234', uid: 'untrusted-spoof' }),
      }),
      env,
      '/api/voice/session',
      identity,
    )) as { capability: string };
    assert.equal(typeof result.capability, 'string');
    await assert.rejects(
      () =>
        voice(
          new Request('https://pilot/api/voice/publish', {
            method: 'POST',
            body: JSON.stringify({
              roomId: 'ABC234',
              sessionId: 'another-session',
              capability: result.capability,
            }),
          }),
          env,
          '/api/voice/publish',
          identity,
        ),
      /VOICE_UNAUTHORIZED/,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
