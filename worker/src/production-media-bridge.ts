import { WorkerEntrypoint } from 'cloudflare:workers';
import {
  search,
  video,
  playlist,
  sponsor,
  readSearchQuota,
  voice,
  voiceConfigured,
  type Env,
} from './index';

// Named service entrypoint only: the public/default production Worker remains
// byte-for-byte the backed-up deployed module. Only a bound account Worker can
// invoke this entrypoint; public HTTPS routes cannot select it.
export class NeonMediaBridge extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health')
      return Response.json({
        youtube: Boolean(this.env.YOUTUBE_API_KEY),
        voice: voiceConfigured(this.env),
      });
    const uid = request.headers.get('X-Verified-Neon-Uid');
    if (!uid || uid.length > 128)
      return Response.json({ error: 'Verified Neon identity required' }, { status: 403 });
    try {
      if (url.pathname.startsWith('/api/voice/') && request.method === 'POST') {
        let published: { sessionId?: string; trackName?: string } | null = null;
        const encoded = request.headers.get('X-Verified-Neon-Publisher');
        if (encoded) {
          if (encoded.length > 2048) throw Error('Invalid publisher');
          published = JSON.parse(encoded);
        }
        const result = await voice(request, this.env, url.pathname, {
          authenticateRoomMember: async () => ({ uid, token: 'internal-identity' }),
          voicePresence: async () => published,
        });
        return Response.json(result);
      }
      if (request.method !== 'GET')
        return Response.json({ error: 'Method not allowed' }, { status: 405 });
      if (url.pathname === '/api/search') return search(request, this.env, url);
      if (url.pathname === '/api/quota') return Response.json(await readSearchQuota(this.env));
      const id = url.pathname.match(/^\/api\/(videos|playlists|sponsor)\/([\w-]+)$/);
      if (id?.[1] === 'videos') return video(request, this.env, id[2]);
      if (id?.[1] === 'playlists') return playlist(request, this.env, id[2]);
      if (id?.[1] === 'sponsor') return sponsor(request, this.env, url, id[2]);
      return Response.json({ error: 'Not found' }, { status: 404 });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Media request failed';
      return Response.json(
        { error: message },
        {
          status:
            message === 'VOICE_UNAUTHORIZED'
              ? 403
              : message === 'VOICE_NOT_FOUND'
                ? 404
                : message.startsWith('Invalid')
                  ? 400
                  : 502,
        },
      );
    }
  }
}
// Used only by the standalone build step. The uploaded production main module
// retains its original default export; it re-exports only the named class.
export default { fetch: () => new Response('Private service entrypoint only', { status: 404 }) };
