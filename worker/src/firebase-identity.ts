import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const project = 'syncbox-f1d41';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

// The UID comes exclusively from a verified ID token, never request JSON or
// a decoded-but-unverified JWT. Kept separate for signature/claim regressions.
export async function firebaseIdentity(token: string, key: JWTVerifyGetKey = keys): Promise<string> {
  const { payload } = await jwtVerify(token, key, {
    algorithms: ['RS256'], audience: project, issuer: `https://securetoken.google.com/${project}`,
    requiredClaims: ['exp', 'iat', 'auth_time', 'sub'], clockTolerance: 0,
  });
  const now = Math.floor(Date.now() / 1000);
  if (!payload.sub || payload.sub.length > 128 || typeof payload.iat !== 'number' || payload.iat > now
    || typeof payload.auth_time !== 'number' || payload.auth_time > now) throw new Error('Invalid Firebase identity');
  return payload.sub;
}
