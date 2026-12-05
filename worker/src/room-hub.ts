import { DurableObject } from 'cloudflare:workers';
import { database, mutateRoom, readPath, roomFromPath, roomReader, type RoomEnv } from './room-store';
import { pathSegments } from './room-policy';
import { canStartQueuedPlayback, type PlaybackStartExpectation } from '../../src/lib/playback-start';

interface Attachment {
  uid: string;
  expires: number;
  connected: number;
  paths: string[];
  messageWindow?: number;
  messageCount?: number;
}
export interface HubEnv extends RoomEnv {
  ROOMS: DurableObjectNamespace;
}
export class SyncboxRoom extends DurableObject<HubEnv> {
  private queue: Promise<unknown> = Promise.resolve();
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const pending = this.queue.then(work, work);
    this.queue = pending.catch(() => undefined);
    return pending;
  }
  constructor(ctx: DurableObjectState, env: HubEnv) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  private send(ws: WebSocket, value: unknown) {
    try {
      ws.send(JSON.stringify(value));
    } catch {
      /* Closed peer. */
    }
  }
  private visible(path: string, value: any) {
    const keys = path.split('/');
    if (keys[0] !== 'rooms' || !['members', 'voice'].includes(keys[2]) || !value) return value;
    const live = new Set(
      this.ctx
        .getWebSockets()
        .filter((ws) => ws.readyState === 1)
        .map((ws) => (ws.deserializeAttachment() as Attachment).uid),
    );
    if (keys.length > 3)
      return keys[2] === 'voice' && (!live.has(keys[3]) || !value._neonRuntime)
        ? null
        : keys.length === 4 && keys[2] === 'members'
          ? { ...value, online: live.has(keys[3]) }
          : value;
    if (keys[2] === 'members')
      return Object.fromEntries(
        Object.entries(value).map(([uid, member]) => [
          uid,
          { ...(member as object), online: live.has(uid) },
        ]),
      );
    return Object.fromEntries(
      Object.entries(value).filter(
        ([uid, voice]) => live.has(uid) && (voice as any)._neonRuntime === true,
      ),
    );
  }
  private async snapshot(ws: WebSocket, path: string, reader?: Awaited<ReturnType<typeof roomReader>>) {
    if (ws.readyState !== 1) return;
    const a = ws.deserializeAttachment() as Attachment;
    if (a.expires <= Date.now()) {
      ws.close(4001, 'Session expired');
      return;
    }
    try {
      this.send(ws, {
        type: 'value',
        path,
        value: this.visible(path, await (reader ? reader.read(a.uid, path) : readPath(this.env, a.uid, path))),
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'Permission denied') {
        try {
          const authorized = reader || await roomReader(this.env, roomFromPath(path));
          if (!authorized.canStay(a.uid)) {
            this.send(ws, {type:'error',path,code:'permission_denied',message:'Permission denied'});
            ws.close(4003, 'Room access removed');
          } else {
            // Losing an optional privileged subscription is not a room kick.
            a.paths = a.paths.filter(p => p !== path);
            ws.serializeAttachment(a);
          }
        } catch {
          this.retryRead(ws, path);
        }
      } else {
        this.retryRead(ws, path);
      }
    }
  }
  private retryRead(ws: WebSocket, path: string) {
    console.warn('room_read_retry', {section:path.split('/')[2] || 'public'});
    try { ws.close(1013, 'Temporary room read failure'); } catch { /* Closed. */ }
  }
  private async publish(paths: string[]) {
    const room = await this.ctx.storage.get<string>('room');
    let reader: Awaited<ReturnType<typeof roomReader>> | undefined;
    try {
      if (room && room !== 'public') reader = await roomReader(this.env, room);
    } catch {
      for (const ws of this.ctx.getWebSockets()) this.retryRead(ws, paths[0] || 'publicRooms');
      return;
    }
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== 1) continue;
      const a = ws.deserializeAttachment() as Attachment;
      for (const path of a.paths) {
        // Every room mutation may affect membership/ban authorization, so each
        // active watcher is checked. Only changed data is emitted otherwise.
        const permissionChanged = paths.some(
          (p) => /\/members(?:\/|$)|\/bans(?:\/|$)/.test(p) || /^rooms\/[A-Z2-9]{6}$/.test(p),
        );
        if (
          permissionChanged ||
          paths.some((p) => p === path || p.startsWith(path + '/') || path.startsWith(p + '/'))
        )
          await this.snapshot(ws, path, reader);
      }
    }
  }
  async fetch(request: Request): Promise<Response> {
    return this.serial(async () => {
      const uid = request.headers.get('X-Syncbox-Uid') || '';
      const room = request.headers.get('X-Syncbox-Room') || '';
      if (!uid || !(room === 'public' || /^[A-Z2-9]{6}$/.test(room)))
        return new Response('Invalid internal request', { status: 403 });
      await this.ctx.storage.put('room', room);
      const url = new URL(request.url);
      if (url.pathname === '/stream') {
        if (room !== 'public') {
          await readPath(this.env, uid, `rooms/${room}/members`);
          await mutateRoom(this.env, uid, { [`rooms/${room}/members/${uid}/online`]: true });
          this.ctx.waitUntil(this.serial(() => this.publish([`rooms/${room}/members`])));
        }
        if (this.ctx.getWebSockets().length >= 200)
          return new Response('Room connection limit', { status: 429 });
        const expires = Number(request.headers.get('X-Syncbox-Expires'));
        if (!Number.isFinite(expires) || expires <= Date.now())
          return new Response('Expired session', { status: 401 });
        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({
          uid,
          expires,
          connected: Date.now(),
          paths: [],
        } satisfies Attachment);
        this.send(server, { type: 'ready', serverTime: Date.now() });
        if (!(await this.ctx.storage.getAlarm()))
          await this.ctx.storage.setAlarm(Date.now() + 45000);
        return new Response(null, {
          status: 101,
          webSocket: client,
          headers: { 'Sec-WebSocket-Protocol': 'syncbox.v1' },
        });
      }
      if (url.pathname === '/read') {
        const path = url.searchParams.get('path') || '';
        if (room === 'public' ? path !== 'publicRooms' : roomFromPath(path) !== room)
          return new Response('Invalid scope', { status: 403 });
        return Response.json({
          value: this.visible(path, await readPath(this.env, uid, path)),
          serverTime: Date.now(),
        });
      }
      if (url.pathname === '/notify') {
        await this.publish(['publicRooms']);
        return Response.json({ ok: true });
      }
      if (url.pathname === '/write') {
        const body = (await request.json()) as {
          changes: Record<string, unknown>;
          createOnly?: boolean;
          startPlayback?: PlaybackStartExpectation;
        };
        if (body.startPlayback) {
          const path = `rooms/${room}/playback`;
          if (Object.keys(body.changes).length !== 1 || !Object.hasOwn(body.changes, path))
            return Response.json({ error: 'Invalid playback start' }, { status: 400 });
          const current = await readPath(this.env, uid, path);
          // This check and the mutation run inside the room's serial queue.
          // A second coordinator or a stale PLAYING callback cannot rebase it.
          if (!canStartQueuedPlayback(current, body.startPlayback))
            return Response.json({ committed: false, serverTime: Date.now() });
        }
        const result = await mutateRoom(this.env, uid, body.changes, body.createOnly === true);
        if (result.committed) {
          this.ctx.waitUntil(this.serial(() => this.publish(result.paths)));
          if (result.paths.some((path) => path.startsWith('publicRooms/'))) {
            this.ctx.waitUntil(
              this.env.ROOMS.get(this.env.ROOMS.idFromName('public')).fetch('https://hub/notify', {
                headers: { 'X-Syncbox-Uid': uid, 'X-Syncbox-Room': 'public' },
              }),
            );
          }
        }
        return Response.json({ committed: result.committed, serverTime: Date.now() });
      }
      return new Response('Not found', { status: 404 });
    }).catch((error) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'Room request failed' },
        { status: error instanceof Error && /Permission denied/.test(error.message) ? 403 : 400 },
      ),
    );
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === 'ping') return;
    await this.serial(async () => {
      if (typeof message !== 'string' || message.length > 2048) {
        ws.close(1008, 'Invalid message');
        return;
      }
      const a = ws.deserializeAttachment() as Attachment;
      const window = Math.floor(Date.now() / 60000);
      a.messageCount = a.messageWindow === window ? (a.messageCount || 0) + 1 : 1;
      a.messageWindow = window;
      if (a.messageCount > 60) {
        ws.close(1008, 'Subscription rate limit');
        return;
      }
      if (a.expires <= Date.now()) {
        ws.close(4001, 'Session expired');
        return;
      }
      let body: { type?: string; path?: string };
      try {
        body = JSON.parse(message);
      } catch {
        ws.close(1008, 'Invalid message');
        return;
      }
      const path = body.path;
      if (typeof path !== 'string') {
        ws.close(1008, 'Invalid path');
        return;
      }
      const room = await this.ctx.storage.get<string>('room');
      try {
        pathSegments(path);
        if (
          path !== 'publicRooms' &&
          !/^rooms\/[A-Z2-9]{6}\/(meta|playback|queue|members|voice|bans|messages|history|activity|diagnostics)$/.test(
            path,
          )
        )
          throw Error('Unsupported subscription');
        if (room === 'public' ? path !== 'publicRooms' : roomFromPath(path) !== room) throw Error();
      } catch {
        ws.close(1008, 'Invalid scope');
        return;
      }
      if (body.type === 'unsubscribe') {
        a.paths = a.paths.filter((p) => p !== path);
        ws.serializeAttachment(a);
        return;
      }
      if (body.type !== 'subscribe' || a.paths.length >= 20) {
        ws.close(1008, 'Subscription limit');
        return;
      }
      if (!a.paths.includes(path)) a.paths.push(path);
      ws.serializeAttachment(a);
      await this.snapshot(ws, path);
    });
  }
  private async disconnected(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment;
    if (
      this.ctx
        .getWebSockets()
        .some(
          (other) =>
            other !== ws &&
            other.readyState === 1 &&
            (other.deserializeAttachment() as Attachment).uid === a.uid,
        )
    )
      return;
    const room = await this.ctx.storage.get<string>('room');
    if (!room || room === 'public') return;
    const sql = database(this.env);
    // Cleanup is server-owned and limited to the disconnected UID. It does not
    // transfer ownership, and a kicked/banned user cannot block cleanup.
    const changed = await sql`WITH revision AS (
      INSERT INTO syncbox_private.room_versions(room_id,revision)
      SELECT ${room},1 WHERE EXISTS(SELECT 1 FROM syncbox_private.documents WHERE path=${'rooms/' + room + '/meta'})
      ON CONFLICT(room_id) DO UPDATE SET revision=syncbox_private.room_versions.revision+1 RETURNING room_id
    ) UPDATE syncbox_private.documents d SET data=CASE
      WHEN path=${'rooms/' + room + '/members'} AND data ? ${a.uid} THEN jsonb_set(data,ARRAY[${a.uid},'online'],'false'::jsonb)
      WHEN path=${'rooms/' + room + '/voice'} THEN data-${a.uid} ELSE data END,version=version+1,updated_at=now()
      FROM revision WHERE d.path=ANY(${['rooms/' + room + '/members', 'rooms/' + room + '/voice']}::text[]) RETURNING path`;
    if (changed.length)
      await this.publish(['rooms/' + room + '/members', 'rooms/' + room + '/voice']);
  }
  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code === 1006 ? 1000 : code, reason);
    } catch {
      /* Already closed. */
    }
    await this.serial(() => this.disconnected(ws));
    if (!this.ctx.getWebSockets().some((socket) => socket.readyState === 1))
      await this.ctx.storage.deleteAlarm();
  }
  async webSocketError(ws: WebSocket) {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      /* Closed. */
    }
    await this.serial(() => this.disconnected(ws));
  }
  async alarm() {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      const last = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || a.connected;
      if (a.expires <= Date.now() || Date.now() - last > 120000) {
        try {
          ws.close(4000, 'Connection timed out');
        } catch {
          /* Closed. */
        }
        await this.serial(() => this.disconnected(ws));
      }
    }
    if (this.ctx.getWebSockets().some((socket) => socket.readyState === 1))
      await this.ctx.storage.setAlarm(Date.now() + 45000);
  }
}
