import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { localServer } from '../src/server.js';

const token = 'segredo-de-teste';

function gate() {
  let open;
  const promise = new Promise((resolve) => { open = resolve; });
  return { promise, open };
}

async function start(context, services) {
  const server = localServer({ token, report: { observe: async () => {} }, ...services });
  const working = [];
  server.on('working', (value) => working.push(value));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { server, working, port: server.address().port };
}

/** Sends one action without waiting for the answer; the connection can be dropped. */
function send(port, path) {
  const origin = 'http://127.0.0.1:' + port;
  const sent = request(origin + path, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Nitido-Token': token },
  });
  sent.on('error', () => {});
  sent.end('{}');
  return sent;
}

const settledWithin = (promise, milliseconds = 150) =>
  Promise.race([promise.then(() => true), wait(milliseconds, false)]);

test('encerrar espera a movimentação em andamento, mesmo com a janela já fechada', async (context) => {
  const entered = gate();
  const release = gate();
  const { server, working, port } = await start(context, {
    cleanup: { execute: async () => { entered.open(); await release.promise; return { moved: [], skipped: [] }; } },
  });
  const sent = send(port, '/api/cleanup/execute');
  await entered.promise;
  sent.destroy();

  const closing = server.shutdown();

  assert.equal(await settledWithin(closing), false);
  release.open();
  assert.equal(await settledWithin(closing, 2000), true);
  assert.deepEqual(working, [true, false]);
});

test('uma tarefa em segundo plano conta como trabalho até terminar', async (context) => {
  const job = gate();
  const { server, working, port } = await start(context, {
    tools: { start: async () => ({ started: true }), list: async () => ({ items: [] }), settled: () => job.promise },
  });
  await once(send(port, '/api/tools/start'), 'response');
  await once(send(port, '/api/tools/list'), 'response');

  assert.deepEqual(working, [true]);
  const closing = server.shutdown();
  assert.equal(await settledWithin(closing), false);
  job.open();
  assert.equal(await settledWithin(closing, 2000), true);
  assert.deepEqual(working, [true, false]);
});

test('uma análise não conta como trabalho e é interrompida ao encerrar', async (context) => {
  const entered = gate();
  let stopped = false;
  const { server, working, port } = await start(context, {
    cleanup: {
      preview: async (body, { signal }) => {
        entered.open();
        await once(signal, 'abort');
        stopped = true;
        return { categories: [] };
      },
    },
  });
  send(port, '/api/cleanup/preview');
  await entered.promise;

  assert.equal(await settledWithin(server.shutdown(), 2000), true);
  await wait(50);
  assert.equal(stopped, true);
  assert.deepEqual(working, []);
});
