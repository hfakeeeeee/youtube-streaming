import { firebaseIdentity } from './firebase-identity';

// A refresh credential is transmitted only to this fixed Firebase endpoint and
// is never returned, stored or logged. Browser-side Firebase may be blocked.
export async function recoverFirebaseIdentity(
  body: { idToken?: unknown; refreshToken?: unknown; expectedUid?: unknown },
  apiKey: string | undefined,
  request: typeof fetch = fetch,
  verify: (token: string) => Promise<string> = firebaseIdentity,
): Promise<string> {
  const matches = (uid: string) => {
    if (body.expectedUid !== undefined && body.expectedUid !== uid) throw new Error('Identity mismatch');
    return uid;
  };
  if (typeof body.idToken === 'string' && body.idToken.length <= 16384) {
    let uid: string | undefined;
    try { uid = await verify(body.idToken); } catch { /* An expired token may be renewed below. */ }
    if (uid) return matches(uid);
  }
  if (!apiKey || typeof body.refreshToken !== 'string' || !body.refreshToken || body.refreshToken.length > 8192) throw new Error('Missing valid Firebase credential');
  const response = await request(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: body.refreshToken }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Firebase refresh rejected');
  const refreshed = await response.json() as { id_token?: unknown };
  if (typeof refreshed.id_token !== 'string') throw new Error('Invalid Firebase refresh response');
  // Verify the returned signature/project too: neither refresh success nor a
  // caller-supplied UID alone authorizes access to imported ownership.
  return matches(await verify(refreshed.id_token));
}
