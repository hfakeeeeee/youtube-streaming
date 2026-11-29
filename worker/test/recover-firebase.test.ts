import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverFirebaseIdentity } from '../src/recover-firebase';

test('valid stored ID token preserves UID without refreshing or trusting a supplied UID', async () => {
  const noNetwork = (async () => { throw Error('Network not expected'); }) as typeof fetch;
  assert.equal(await recoverFirebaseIdentity({ idToken: 'valid', expectedUid: 'owner' }, 'fixed-key', noNetwork, async () => 'owner'), 'owner');
  await assert.rejects(() => recoverFirebaseIdentity({ idToken: 'valid', expectedUid: 'another-owner' }, 'fixed-key', noNetwork, async () => 'owner'), /mismatch/);
});
test('expired ID token can recover using refresh credential; new token still needs verified project and UID', async () => {
  let called = 0;
  const request = (async (input, options) => {
    called++;
    assert.equal(String(input), 'https://securetoken.googleapis.com/v1/token?key=fixed-key');
    assert.equal(new URLSearchParams(String(options?.body)).get('grant_type'), 'refresh_token');
    assert.equal(new URLSearchParams(String(options?.body)).get('refresh_token'), 'credential');
    return Response.json({ id_token: 'refreshed', refresh_token: 'never-returned' });
  }) as typeof fetch;
  const verify = async (token: string) => { if (token !== 'refreshed') throw Error('Expired or invalid'); return 'original-owner'; };
  assert.equal(await recoverFirebaseIdentity({ idToken: 'expired', refreshToken: 'credential', expectedUid: 'original-owner' }, 'fixed-key', request, verify), 'original-owner');
  assert.equal(called, 1);
  await assert.rejects(() => recoverFirebaseIdentity({ refreshToken: 'credential', expectedUid: 'someone-else' }, 'fixed-key', request, verify), /mismatch/);
  await assert.rejects(() => recoverFirebaseIdentity({ refreshToken: 'credential' }, 'fixed-key', request, async () => { throw Error('Wrong Firebase project'); }));
});
test('forged token, missing credential and failed refresh cannot issue an identity', async () => {
  const denied = (async () => new Response('{}', { status: 400 })) as typeof fetch;
  const invalid = async () => { throw Error('Bad signature'); };
  await assert.rejects(() => recoverFirebaseIdentity({ idToken: 'forged', expectedUid: 'owner' }, 'key', denied, invalid));
  await assert.rejects(() => recoverFirebaseIdentity({ refreshToken: 'invalid' }, 'key', denied, invalid));
  await assert.rejects(() => recoverFirebaseIdentity({ expectedUid: 'owner' }, 'key', denied, invalid));
});
