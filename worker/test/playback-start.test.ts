import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { canStartQueuedPlayback } from '../../src/lib/playback-start';

// Execute the actual Durable Object request handler, replacing its runtime and
// database boundary only. No production network or database is accessed.
function hubFixture(denied = false) {
  const state = { status: 'paused', reason: 'queue', revision: 1, video: { id: 'M7lc1UVf-VE' } };
  let mutations = 0;
  const pending: Promise<unknown>[] = [];
  const context = {
    storage: { put: async () => undefined, get: async () => 'TESTAB' },
    getWebSockets: () => [], setWebSocketAutoResponse: () => undefined,
    waitUntil: (promise: Promise<unknown>) => pending.push(promise),
  };
  const source = readFileSync(new URL('../src/room-hub.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports: Record<string, any> = {};
  const store = {
    readPath: async () => { if (denied) throw Error('Permission denied'); return { ...state }; },
    mutateRoom: async (_env: unknown, _uid: string, changes: Record<string, any>) => {
      mutations++;
      await new Promise(resolve => setTimeout(resolve, 5));
      Object.assign(state, changes['rooms/TESTAB/playback']);
      return { committed: true, paths: ['rooms/TESTAB/playback'] };
    },
    roomReader: async () => ({ canStay: () => true }),
  };
  vm.runInNewContext(compiled, {
    exports, Response, Request, URL, console, Error,
    WebSocketRequestResponsePair: class {},
    require: (name: string) => {
      if (name === 'cloudflare:workers') return { DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } };
      if (name === './room-store') return store;
      if (name === './room-policy') return {};
      if (name === '../../src/lib/playback-start') return { canStartQueuedPlayback };
      throw Error('Unexpected test dependency ' + name);
    },
  });
  const hub = new exports.SyncboxRoom(context, {});
  const request = (videoId = 'M7lc1UVf-VE', revision = 1) => new Request('https://hub/write', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Syncbox-Uid': 'owner', 'X-Syncbox-Room': 'TESTAB' },
    body: JSON.stringify({ changes: { 'rooms/TESTAB/playback': { ...state, status: 'playing', position: 0, revision: 2 } }, startPlayback: { videoId, revision } }),
  });
  return { hub, request, pending, mutations: () => mutations };
}

test('two concurrent start requests commit only once in the real room handler', async () => {
  const f = hubFixture();
  const responses = await Promise.all([f.hub.fetch(f.request()), f.hub.fetch(f.request())]);
  const results = await Promise.all(responses.map(response => response.json()));
  assert.deepEqual(results.map(result => result.committed), [true, false]);
  assert.equal(f.mutations(), 1);
  await Promise.all(f.pending);
});
test('stale track/revision and unauthorized startup never mutate room playback', async () => {
  const f = hubFixture();
  assert.equal((await (await f.hub.fetch(f.request('other-video'))).json()).committed, false);
  assert.equal((await (await f.hub.fetch(f.request('M7lc1UVf-VE', 0))).json()).committed, false);
  assert.equal(f.mutations(), 0);
  const denied = hubFixture(true);
  assert.equal((await denied.hub.fetch(denied.request())).status, 403);
  assert.equal(denied.mutations(), 0);
});
