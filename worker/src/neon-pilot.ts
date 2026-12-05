import { neon } from '@neondatabase/serverless';
import { recoverFirebaseIdentity } from './recover-firebase';
import { redeemGrantSQL } from './recovery-grant';
import { roomFromPath, readPath } from './room-store';
import {
  search,
  video,
  playlist,
  sponsor,
  readSearchQuota,
  voice,
  voiceConfigured,
  type Env as MediaEnv,
} from './index';
export { SyncboxRoom } from './room-hub';

interface Env extends MediaEnv {
  NEON_DATABASE_URL: string;
  ALLOWED_ORIGINS: string;
  FIREBASE_WEB_API_KEY?: string;
  ROOMS: DurableObjectNamespace;
  MEDIA?: Fetcher;
  STAGE?: string;
}
const project = 'weathered-sea-24652542';
const branch = 'br-mute-bar-bi4p5vpb';
const hash = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
async function boundedJSON(request: Request, max: number): Promise<any> {
  if (!request.body) throw Error('Missing body');
  const reader = request.body.getReader();
  let bytes = 0,
    text = '';
  const decoder = new TextDecoder();
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      throw Error('Request too large');
    }
    text += decoder.decode(part.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
async function privateMedia(
  env: Env,
  request: Request,
  uid: string,
  body?: unknown,
  publisher?: unknown,
) {
  const headers = new Headers({ 'X-Verified-Neon-Uid': uid });
  const origin = request.headers.get('Origin');
  if (origin) headers.set('Origin', origin);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (publisher && typeof publisher === 'object') {
    const value = publisher as { sessionId?: string; trackName?: string };
    const encoded = JSON.stringify({
      sessionId: value.sessionId,
      trackName: value.trackName,
    }).replace(/[^\x20-\x7e]/g, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    headers.set('X-Verified-Neon-Publisher', encoded);
  }
  return env.MEDIA!.fetch(
    new Request(request.url, {
      method: request.method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map((value) => value.trim());
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    if (origin && allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers });
    if (origin && !allowed.includes(origin)) return reply({ error: 'Origin not allowed' }, 403);
    if (request.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        },
      });
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && request.method === 'GET') {
      let media = { voice: voiceConfigured(env), youtube: Boolean(env.YOUTUBE_API_KEY) };
      if (env.MEDIA) {
        try {
          const r = await env.MEDIA.fetch('https://media/health');
          if (r.ok) media = await r.json();
        } catch {
          media = { voice: false, youtube: false };
        }
      }
      return reply({
        ok: true,
        backend: 'neon',
        stage: env.STAGE || 'room-pilot',
        ...media,
        project,
        branch,
      });
    }
    // Both the secret and this code pin the trial branch, not production.
    let databaseURL: URL;
    try {
      databaseURL = new URL(env.NEON_DATABASE_URL);
    } catch {
      return reply({ error: 'Pilot configuration unavailable' }, 503);
    }
    if (
      databaseURL.hostname.replace('-pooler', '') !==
        'ep-summer-star-bic39f8q.c-5.ap-southeast-1.aws.neon.tech' ||
      databaseURL.pathname !== '/neondb'
    )
      return reply({ error: 'Pilot target mismatch' }, 503);
    const sql = neon(env.NEON_DATABASE_URL);
    try {
      const fingerprint = await hash(
        (url.pathname.startsWith('/api/identity/') ? 'identity:' : 'app:') +
          (request.headers.get('CF-Connecting-IP') || 'unknown'),
      );
      const window = Math.floor(Date.now() / 60000);
      const limit = url.pathname.startsWith('/api/identity/') ? 30 : 600;
      const limited =
        await sql`INSERT INTO syncbox_private.rate_limits(fingerprint,window_id,requests) VALUES(${fingerprint},${window},1) ON CONFLICT(fingerprint,window_id) DO UPDATE SET requests=syncbox_private.rate_limits.requests+1 WHERE syncbox_private.rate_limits.requests<${limit} RETURNING requests`;
      if (!limited.length) return reply({ error: 'Too many requests' }, 429);
      if (url.pathname === '/api/identity/guest' && request.method === 'POST') {
        if (!origin) return reply({ error: 'Browser origin required' }, 403);
        const token = [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join('');
        const uid = 'neon-' + crypto.randomUUID();
        await sql`INSERT INTO syncbox_private.sessions(token_hash,uid,source,expires_at) VALUES(${await hash(token)},${uid},'guest',now()+interval '30 days')`;
        return reply({ uid, token, expiresIn: 2592000 });
      }
      if (
        ['/api/identity/firebase', '/api/identity/recovery'].includes(url.pathname) &&
        request.method === 'POST'
      ) {
        if (!origin) return reply({ error: 'Browser origin required' }, 403);
        // Bounded body read even if Content-Length is absent or dishonest.
        if (!request.body) return reply({ error: 'Missing token' }, 400);
        const reader = request.body.getReader();
        let text = '';
        let bytes = 0;
        const decoder = new TextDecoder();
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 16384) {
            await reader.cancel();
            return reply({ error: 'Request too large' }, 413);
          }
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
        if (url.pathname === '/api/identity/recovery') {
          let grant: string;
          try {
            const body = JSON.parse(text);
            if (typeof body?.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token))
              throw Error();
            grant = body.token;
          } catch {
            return reply({ error: 'Tệp khôi phục không hợp lệ.' }, 400);
          }
          const token = [...crypto.getRandomValues(new Uint8Array(32))]
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('');
          const recovered = await sql.query(redeemGrantSQL, [await hash(grant), await hash(token)]);
          if (!recovered.length)
            return reply({ error: 'Tệp khôi phục đã dùng, hết hạn hoặc không hợp lệ.' }, 401);
          const uid = String(recovered[0].uid);
          return reply({ uid, token, expiresIn: 2592000 });
        }
        let uid: string;
        try {
          const body = JSON.parse(text);
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
          uid = await recoverFirebaseIdentity(body, env.FIREBASE_WEB_API_KEY);
        } catch {
          return reply(
            {
              error:
                'Không xác minh được phiên Firebase đã lưu. Giữ tab Owner đang mở và báo lại lỗi; không xóa dữ liệu trình duyệt.',
            },
            401,
          );
        }
        const session = [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join('');
        const digest = await hash(session);
        await sql`INSERT INTO syncbox_private.sessions(token_hash,uid,source,expires_at) VALUES(${digest},${uid},'firebase',now()+interval '30 days')`;
        const rooms =
          await sql`SELECT split_part(path,'/',2) AS "roomId",data->>'name' AS name FROM syncbox_private.documents WHERE path LIKE 'rooms/%/meta' AND data->>'hostUid'=${uid}`;
        return reply({ uid, token: session, ownedRooms: rooms, expiresIn: 2592000 });
      }
      const protocols =
        request.headers
          .get('Sec-WebSocket-Protocol')
          ?.split(',')
          .map((value) => value.trim()) || [];
      const socketToken =
        request.headers.get('Upgrade')?.toLowerCase() === 'websocket' &&
        protocols.includes('syncbox.v1')
          ? protocols.find((value) => /^session\.[a-f0-9]{64}$/.test(value))?.slice(8)
          : undefined;
      const token =
        request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || socketToken;
      if (!token) return reply({ error: 'Sign in required' }, 401);
      const sessions =
        await sql`SELECT uid,expires_at FROM syncbox_private.sessions WHERE token_hash=${await hash(token)} AND expires_at>now()`;
      if (!sessions.length) return reply({ error: 'Sign in required' }, 401);
      const uid = String(sessions[0].uid);
      if (url.pathname.startsWith('/api/voice/') && request.method === 'POST') {
        try {
          if (env.MEDIA) {
            const body = await boundedJSON(request, 1100000);
            if (!body || typeof body.roomId !== 'string' || !/^[A-Z2-9]{6}$/.test(body.roomId))
              return reply({ error: 'Invalid room ID' }, 400);
            const room = body.roomId;
            const memberResponse = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
              'https://hub/read?path=' + encodeURIComponent(`rooms/${room}/members/${uid}`),
              { headers: { 'X-Syncbox-Uid': uid, 'X-Syncbox-Room': room } },
            );
            const member = memberResponse.ok
              ? ((await memberResponse.json()) as { value?: { online?: boolean } }).value
              : null;
            if (!member?.online) return reply({ error: 'VOICE_UNAUTHORIZED' }, 403);
            let publisher: unknown;
            if (url.pathname === '/api/voice/subscribe') {
              if (typeof body.publisherUid !== 'string' || body.publisherUid.length > 128)
                return reply({ error: 'Invalid publisher' }, 400);
              const r = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
                'https://hub/read?path=' +
                  encodeURIComponent(`rooms/${room}/voice/${body.publisherUid}`),
                { headers: { 'X-Syncbox-Uid': uid, 'X-Syncbox-Room': room } },
              );
              if (r.ok) publisher = ((await r.json()) as { value: unknown }).value;
            }
            const result = await privateMedia(env, request, uid, body, publisher);
            const outgoing = new Headers(result.headers);
            for (const [name, value] of Object.entries(headers)) outgoing.set(name, value);
            return new Response(result.body, { status: result.status, headers: outgoing });
          }
          const result = await voice(request, env, url.pathname, {
            authenticateRoomMember: async (_request, _env, roomId) => {
              const member = await readPath(env, uid, `rooms/${roomId}/members/${uid}`);
              if (!member || member.online !== true) throw Error('VOICE_UNAUTHORIZED');
              return { uid, token: uid };
            },
            voicePresence: async (_env, roomId, _token, publisherUid) => {
              const response = await env.ROOMS.get(env.ROOMS.idFromName(roomId)).fetch(
                'https://hub/read?path=' +
                  encodeURIComponent(`rooms/${roomId}/voice/${publisherUid}`),
                { headers: { 'X-Syncbox-Uid': uid, 'X-Syncbox-Room': roomId } },
              );
              if (!response.ok) return null;
              const result = (await response.json()) as {
                value: { sessionId?: string; trackName?: string } | null;
              };
              return result.value;
            },
          });
          return reply(result);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Voice request failed';
          return reply({ error: message }, message === 'VOICE_UNAUTHORIZED' ? 403 : 502);
        }
      }
      if (request.method === 'GET') {
        const scope =
          url.pathname === '/api/search'
            ? 'search'
            : /^\/api\/(videos|playlists)\//.test(url.pathname)
              ? 'metadata'
              : url.pathname.startsWith('/api/sponsor/')
                ? 'sponsor'
                : null;
        if (scope) {
          const budget = scope === 'search' ? 12 : scope === 'metadata' ? 60 : 120;
          const key = await hash(scope + ':' + uid);
          const permitted =
            await sql`INSERT INTO syncbox_private.rate_limits(fingerprint,window_id,requests) VALUES(${key},${window},1) ON CONFLICT(fingerprint,window_id) DO UPDATE SET requests=syncbox_private.rate_limits.requests+1 WHERE syncbox_private.rate_limits.requests<${budget} RETURNING requests`;
          if (!permitted.length) return reply({ error: 'Too many media requests' }, 429);
          if (env.MEDIA) {
            const r = await privateMedia(env, request, uid);
            const outgoing = new Headers(r.headers);
            for (const [name, value] of Object.entries(headers)) outgoing.set(name, value);
            return new Response(r.body, { status: r.status, headers: outgoing });
          }
          if (scope !== 'sponsor' && !env.YOUTUBE_API_KEY)
            return reply({ error: 'YouTube chưa được cấu hình trên Worker thử.' }, 503);
          if (scope === 'search') return search(request, env, url);
          const videoID = url.pathname.match(/^\/api\/videos\/([\w-]+)$/)?.[1];
          if (videoID) return video(request, env, videoID);
          const playlistID = url.pathname.match(/^\/api\/playlists\/([\w-]+)$/)?.[1];
          if (playlistID) return playlist(request, env, playlistID);
          const sponsorID = url.pathname.match(/^\/api\/sponsor\/([\w-]+)$/)?.[1];
          if (sponsorID) return sponsor(request, env, url, sponsorID);
        }
        if (url.pathname === '/api/quota') {
          if (env.MEDIA) {
            const r = await privateMedia(env, request, uid);
            return reply(await r.json(), r.status);
          }
          return reply(await readSearchQuota(env));
        }
      }
      const stream = url.pathname.match(/^\/api\/stream\/(public|[A-Z2-9]{6})$/);
      if (
        stream &&
        request.method === 'GET' &&
        request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
      ) {
        return env.ROOMS.get(env.ROOMS.idFromName(stream[1])).fetch(
          new Request('https://hub/stream', {
            headers: {
              Upgrade: 'websocket',
              'X-Syncbox-Uid': uid,
              'X-Syncbox-Room': stream[1],
              'X-Syncbox-Expires': String(new Date(sessions[0].expires_at).getTime()),
            },
          }),
        );
      }
      if (url.pathname === '/api/data' && ['GET', 'POST'].includes(request.method)) {
        let room: string;
        let target: string;
        let body: string | undefined;
        if (request.method === 'GET') {
          const path = url.searchParams.get('path') || '';
          room = path === 'publicRooms' ? 'public' : roomFromPath(path);
          target = 'https://hub/read?path=' + encodeURIComponent(path);
        } else {
          if (!request.body) return reply({ error: 'Missing update' }, 400);
          const reader = request.body.getReader();
          let text = '';
          let bytes = 0;
          const decoder = new TextDecoder();
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > 262144) {
              await reader.cancel();
              return reply({ error: 'Update too large' }, 413);
            }
            text += decoder.decode(part.value, { stream: true });
          }
          text += decoder.decode();
          const value = JSON.parse(text);
          if (
            !value?.changes ||
            typeof value.changes !== 'object' ||
            Array.isArray(value.changes) ||
            Object.keys(value.changes).length > 250
          )
            return reply({ error: 'Invalid update' }, 400);
          room = roomFromPath(Object.keys(value.changes)[0] || '');
          target = 'https://hub/write';
          if (value.startPlayback && (!Number.isFinite(value.startPlayback.revision) || typeof value.startPlayback.videoId !== 'string' || !/^[\w-]{11}$/.test(value.startPlayback.videoId)))
            return reply({ error: 'Invalid playback start condition' }, 400);
          body = JSON.stringify({ changes: value.changes, createOnly: value.createOnly === true, startPlayback: value.startPlayback });
          const key = await hash('write:' + uid);
          const allowed =
            await sql`INSERT INTO syncbox_private.rate_limits(fingerprint,window_id,requests) VALUES(${key},${window},1) ON CONFLICT(fingerprint,window_id) DO UPDATE SET requests=syncbox_private.rate_limits.requests+1 WHERE syncbox_private.rate_limits.requests<120 RETURNING requests`;
          if (!allowed.length) return reply({ error: 'Write rate limit reached' }, 429);
        }
        const response = await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
          new Request(target, {
            method: request.method,
            headers: {
              'Content-Type': 'application/json',
              'X-Syncbox-Uid': uid,
              'X-Syncbox-Room': room,
            },
            ...(body ? { body } : {}),
          }),
        );
        const outgoing = new Headers(response.headers);
        for (const [name, value] of Object.entries(headers)) outgoing.set(name, value);
        return new Response(response.body, { status: response.status, headers: outgoing });
      }
      if (request.method === 'GET' && url.pathname === '/api/me') {
        const rooms =
          await sql`SELECT split_part(path,'/',2) AS "roomId",data->>'name' AS name FROM syncbox_private.documents WHERE path LIKE 'rooms/%/meta' AND data->>'hostUid'=${uid}`;
        return reply({ uid, ownedRooms: rooms, backend: 'neon' });
      }
      if (request.method === 'GET' && url.pathname === '/api/public-rooms') {
        const rows =
          await sql`SELECT split_part(path,'/',2) AS "roomId",data FROM syncbox_private.documents WHERE path LIKE 'publicRooms/%'`;
        return reply(rows.map((row) => ({ ...row.data, roomId: row.roomId })));
      }
      return reply({ error: 'Not found; room writes are not enabled in this stage' }, 404);
    } catch {
      return reply({ error: 'Pilot request failed; please try again' }, 503);
    }
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const sql = neon(env.NEON_DATABASE_URL);
    await sql`DELETE FROM syncbox_private.rate_limits WHERE window_id<${Math.floor(Date.now() / 60000) - 1440}`;
    await sql`DELETE FROM syncbox_private.sessions WHERE expires_at<now()`;
  },
} satisfies ExportedHandler<Env>;
