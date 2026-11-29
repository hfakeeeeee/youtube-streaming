import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose';
import { firebaseIdentity } from '../src/firebase-identity';

test('accepts the old UID only with a valid signature and Firebase project claims', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const now = Math.floor(Date.now() / 1000);
  const jwk = await exportJWK(publicKey);
  const keys = createLocalJWKSet({ keys: [{ ...jwk, kid: 'test', alg: 'RS256' }] });
  const sign = (changes: Record<string, unknown> = {}) => new SignJWT({ sub: 'original-owner-uid', aud: 'syncbox-f1d41', iss: 'https://securetoken.google.com/syncbox-f1d41', iat: now, auth_time: now - 1000, exp: now + 1000, ...changes }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey);
  assert.equal(await firebaseIdentity(await sign(), keys), 'original-owner-uid');
  for (const changes of [{ aud: 'trackly-f0f3c' }, { iss: 'https://attacker.example' }, { exp: now - 1 }, { iat: now + 100 }, { auth_time: now + 100 }, { sub: '' }]) await assert.rejects(() => sign(changes).then(token => firebaseIdentity(token, keys)));
  const token = await sign();
  const parts = token.split('.');
  parts[1] = Buffer.from(JSON.stringify({ sub: 'someone-else', aud: 'syncbox-f1d41' })).toString('base64url');
  await assert.rejects(() => firebaseIdentity(parts.join('.'), keys));
  await assert.rejects(() => firebaseIdentity('not-a-token', keys));
});
