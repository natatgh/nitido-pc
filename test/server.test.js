import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { localServer } from '../src/server.js';

async function startTestServer(context, cleanup, diskMap) {
  const root = await mkdtemp(join(tmpdir(), 'nitido-http-test-'));
  await writeFile(join(root, 'hello.txt'), 'abc');
  const server = localServer({
    cleanup,
    diskMap,
    token: 'segredo-de-teste',
    overview: async () => ({ platform: 'Windows' }),
    registeredAreas: {
      temp: { label: 'Temporários', path: () => root, candidate: true },
      downloads: { label: 'Downloads', path: () => join(root, 'missing') },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('serve o painel, carrega o diagnóstico e analisa arquivos pela API real', async (context) => {
  const base = await startTestServer(context);
  const panel = await fetch(base);
  assert.equal(panel.status, 200);
  assert.match(panel.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await panel.text(), /<title>Nítido PC<\/title>/);
  assert.match((await fetch(base + '/styles.css')).headers.get('content-type'), /text\/css/);
  assert.match((await fetch(base + '/app.js')).headers.get('content-type'), /application\/javascript/);

  const diagnostics = await fetch(base + '/api/diagnostics');
  assert.equal(diagnostics.status, 200);
  assert.deepEqual(await diagnostics.json(), { platform: 'Windows' });

  const scan = await fetch(base + '/api/scan/temp');
  assert.equal(scan.status, 200);
  const result = await scan.json();
  assert.equal(result.files, 1);
  assert.equal(result.bytes, 3);
});

test('diferencia uma pasta indisponível de resultado vazio e rejeita caminhos e métodos externos', async (context) => {
  const base = await startTestServer(context);
  for (const [path, options, expected] of [
    ['/api/scan/downloads', {}, 422],
    ['/api/scan/__proto__', {}, 404],
    ['/api/scan/%2e%2e%2fhome', {}, 404],
    ['/api/scan/temp', { method: 'POST' }, 405],
  ]) {
    const response = await fetch(base + path, options);
    assert.equal(response.status, expected);
    assert.ok((await response.json()).error);
  }

  await new Promise((resolve, reject) => {
    const foreign = request(base + '/api/diagnostics', {
      headers: { Host: 'example.invalid' },
    }, (response) => {
      try {
        assert.equal(response.statusCode, 403);
        response.resume();
        response.once('end', resolve);
      } catch (error) {
        reject(error);
      }
    });
    foreign.on('error', reject);
    foreign.end();
  });
});

test('só aceita limpeza por POST vindo do próprio painel', async (context) => {
  const calls = [];
  const base = await startTestServer(context, {
    preview: async () => { calls.push('preview'); return { planId: 'p', categories: [] }; },
    execute: async (body) => { calls.push(body); return { moved: [] }; },
    restore: async () => ({ restored: true }),
  });
  const own = { Origin: base, 'Content-Type': 'application/json', 'X-Nitido-Token': 'segredo-de-teste' };
  const post = (path, headers, body = '{}') => fetch(base + path, { method: 'POST', headers, body });

  for (const headers of [
    { 'Content-Type': 'application/json' },
    { ...own, Origin: 'http://example.invalid' },
    { ...own, 'Content-Type': 'text/plain' },
    { ...own, 'X-Nitido-Token': 'errado' },
    { Origin: base, 'Content-Type': 'application/json' },
  ]) {
    assert.equal((await post('/api/cleanup/preview', headers)).status, 403);
  }
  assert.equal((await fetch(base + '/api/cleanup/preview')).status, 405);
  assert.equal((await post('/api/cleanup/execute', own, '{quebrado')).status, 400);
  assert.equal((await post('/api/cleanup/execute', own, '"' + 'a'.repeat(200000) + '"')).status, 413);
  assert.equal((await post('/api/cleanup/apagar', own)).status, 404);
  assert.deepEqual(calls, []);

  assert.equal((await post('/api/cleanup/preview', own)).status, 200);
  assert.equal((await post('/api/cleanup/execute', own, '{"planId":"p","itemIds":["i"]}')).status, 200);
  assert.deepEqual(calls, ['preview', { planId: 'p', itemIds: ['i'] }]);
});

test('protege as rotas do mapa com a mesma chave do painel', async (context) => {
  const calls = [];
  const diskMap = { scan: async (body) => { calls.push(body); return { ok: true }; } };
  const base = await startTestServer(context, undefined, diskMap);
  const own = { Origin: base, 'Content-Type': 'application/json', 'X-Nitido-Token': 'segredo-de-teste' };
  const post = (path, headers) => fetch(base + path, { method: 'POST', headers, body: '{"rootId":"downloads"}' });
  assert.equal((await post('/api/map/scan', { ...own, 'X-Nitido-Token': 'errado' })).status, 403);
  assert.equal((await post('/api/map/apagar', own)).status, 404);
  assert.equal((await fetch(base + '/api/map/scan')).status, 405);
  assert.equal((await post('/api/map/scan', own)).status, 200);
  assert.deepEqual(calls, [{ rootId: 'downloads' }]);
});

test('a lista da Lixeira responde mesmo durante uma análise', async (context) => {
  let release;
  const cleanup = { preview: () => new Promise((resolve) => { release = resolve; }) };
  const trash = { register() {}, list: async () => ({ items: [] }) };
  const server = localServer({ cleanup, trash, diskMap: {}, token: 'segredo-de-teste' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path) => fetch(base + path, {
    method: 'POST', body: '{}',
    headers: { Origin: base, 'Content-Type': 'application/json', 'X-Nitido-Token': 'segredo-de-teste' },
  });
  const slow = post('/api/cleanup/preview');
  while (!release) await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal((await post('/api/trash/list')).status, 200);
  release({});
  await slow;
});

test('entrega todos os arquivos da interface e protege Lixeira e inicialização', async (context) => {
  const base = await startTestServer(context);
  const page = await (await fetch(base)).text();
  for (const [, asset] of page.matchAll(/(?:src|href)="(\/[a-z-]+\.(?:js|css))"/g)) {
    assert.equal((await fetch(base + asset)).status, 200, asset);
  }
  for (const name of ['api-client', 'home', 'cleanup', 'diskmap', 'copies', 'trash', 'restore', 'startup', 'tweaks', 'pixel']) {
    assert.equal((await fetch(base + '/' + name + '.js')).status, 200, name);
  }
  for (const route of ['/api/trash/list', '/api/startup/list', '/api/startup/toggle', '/api/tweaks/list', '/api/tweaks/apply', '/api/tweaks/undo']) {
    const response = await fetch(base + route, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 403, route);
  }
});
