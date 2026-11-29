import { neon } from '@neondatabase/serverless';
import { recoverFirebaseIdentity } from './recover-firebase';
import { redeemGrantSQL } from './recovery-grant';

interface Env { NEON_DATABASE_URL: string; ALLOWED_ORIGINS: string; FIREBASE_WEB_API_KEY?: string }
const project = 'weathered-sea-24652542';
const branch = 'br-mute-bar-bi4p5vpb';
const hash = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(byte => byte.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map(value => value.trim());
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !allowed.includes(origin)) return reply({ error: 'Origin not allowed' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' } });
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && request.method === 'GET') return reply({ ok: true, backend: 'neon', stage: 'identity-and-read-only', project, branch });
    // Both the secret and this code pin the trial branch, not production.
    let databaseURL: URL;
    try { databaseURL = new URL(env.NEON_DATABASE_URL); } catch { return reply({ error: 'Pilot configuration unavailable' }, 503); }
    if (databaseURL.hostname.replace('-pooler', '') !== 'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' || databaseURL.pathname !== '/neondb') return reply({ error: 'Pilot target mismatch' }, 503);
    const sql = neon(env.NEON_DATABASE_URL);
    try {
      const fingerprint = await hash(request.headers.get('CF-Connecting-IP') || 'unknown');
      const window = Math.floor(Date.now() / 60000);
      const limited = await sql`INSERT INTO syncbox_private.rate_limits(fingerprint,window_id,requests) VALUES(${fingerprint},${window},1) ON CONFLICT(fingerprint,window_id) DO UPDATE SET requests=syncbox_private.rate_limits.requests+1 WHERE syncbox_private.rate_limits.requests<30 RETURNING requests`;
      if (!limited.length) return reply({ error: 'Too many requests' }, 429);
      if (['/api/identity/firebase', '/api/identity/recovery'].includes(url.pathname) && request.method === 'POST') {
        if (!origin) return reply({ error: 'Browser origin required' }, 403);
        // Bounded body read even if Content-Length is absent or dishonest.
        if (!request.body) return reply({ error: 'Missing token' }, 400);
        const reader = request.body.getReader();
        let text = ''; let bytes = 0;
        const decoder = new TextDecoder();
        for (;;) { const part = await reader.read(); if (part.done) break; bytes += part.value.byteLength; if (bytes > 16384) { await reader.cancel(); return reply({ error: 'Request too large' }, 413); } text += decoder.decode(part.value, { stream: true }); }
        text += decoder.decode();
        if (url.pathname === '/api/identity/recovery') {
          let grant: string;
          try { const body=JSON.parse(text); if(typeof body?.token!=='string'||!(/^[a-f0-9]{64}$/.test(body.token))) throw Error(); grant=body.token; }
          catch { return reply({error:'Tệp khôi phục không hợp lệ.'},400); }
          const token=[...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          const recovered=await sql.query(redeemGrantSQL,[await hash(grant),await hash(token)]);
          if(!recovered.length) return reply({error:'Tệp khôi phục đã dùng, hết hạn hoặc không hợp lệ.'},401);
          const uid=String(recovered[0].uid);
          return reply({uid,token,expiresIn:2592000});
        }
        let uid: string;
        try { const body = JSON.parse(text); if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(); uid = await recoverFirebaseIdentity(body, env.FIREBASE_WEB_API_KEY); } catch { return reply({ error: 'Không xác minh được phiên Firebase đã lưu. Giữ tab Owner đang mở và báo lại lỗi; không xóa dữ liệu trình duyệt.' }, 401); }
        const session = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const digest = await hash(session);
        await sql`INSERT INTO syncbox_private.sessions(token_hash,uid,source,expires_at) VALUES(${digest},${uid},'firebase',now()+interval '30 days')`;
        const rooms = await sql`SELECT split_part(path,'/',2) AS "roomId",data->>'name' AS name FROM syncbox_private.documents WHERE path LIKE 'rooms/%/meta' AND data->>'hostUid'=${uid}`;
        return reply({ uid, token: session, ownedRooms: rooms, expiresIn: 2592000 });
      }
      const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (!token) return reply({ error: 'Sign in required' }, 401);
      const sessions = await sql`SELECT uid FROM syncbox_private.sessions WHERE token_hash=${await hash(token)} AND expires_at>now()`;
      if (!sessions.length) return reply({ error: 'Sign in required' }, 401);
      const uid = String(sessions[0].uid);
      if (request.method === 'GET' && url.pathname === '/api/me') {
        const rooms = await sql`SELECT split_part(path,'/',2) AS "roomId",data->>'name' AS name FROM syncbox_private.documents WHERE path LIKE 'rooms/%/meta' AND data->>'hostUid'=${uid}`;
        return reply({ uid, ownedRooms: rooms, backend: 'neon' });
      }
      if (request.method === 'GET' && url.pathname === '/api/public-rooms') {
        const rows = await sql`SELECT split_part(path,'/',2) AS "roomId",data FROM syncbox_private.documents WHERE path LIKE 'publicRooms/%'`;
        return reply(rows.map(row => ({ ...row.data, roomId: row.roomId })));
      }
      return reply({ error: 'Not found; room writes are not enabled in this stage' }, 404);
    } catch { return reply({ error: 'Pilot request failed; please try again' }, 503); }
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const sql = neon(env.NEON_DATABASE_URL);
    await sql`DELETE FROM syncbox_private.rate_limits WHERE window_id<${Math.floor(Date.now() / 60000) - 1440}`;
    await sql`DELETE FROM syncbox_private.sessions WHERE expires_at<now()`;
  },
} satisfies ExportedHandler<Env>;
