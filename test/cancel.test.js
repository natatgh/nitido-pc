import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { findDuplicates, outsidePrograms } from '../src/duplicates.js';
import { localServer } from '../src/server.js';
import { memoryStore, createTrash } from '../src/trash.js';
import { buildTree } from '../src/tree.js';

async function fixture(context) {
  const root = await mkdtemp(join(tmpdir(), 'nitido-cancela-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'dentro'));
  for (const name of ['a.bin', 'b.bin', join('dentro', 'c.bin')]) await writeFile(join(root, name), 'igual'.repeat(100));
  return root;
}

const limits = (extra) => ({ maxEntries: 100, deadline: Date.now() + 5000, ...extra });
const aborted = () => AbortSignal.abort();

test('um mapa cancelado para e se declara parcial', async (context) => {
  const root = await fixture(context);

  const tree = await buildTree(root, 'Teste', limits({ signal: aborted() }));

  assert.equal(tree.files.length, 0);
  assert.equal(tree.partial, true);
  assert.equal(tree.cancelled, true);
});

test('uma comparação cancelada não confirma o que não leu', async (context) => {
  const tree = await buildTree(await fixture(context), 'Teste', limits());

  const result = await findDuplicates(tree, { minimumBytes: 1, maxBytes: 1e9, maxMilliseconds: 5000, signal: aborted() });

  assert.deepEqual(result, { groups: [], partial: true, cancelled: true });
});

test('uma prévia de limpeza cancelada avisa que é parcial', async (context) => {
  const root = await fixture(context);
  const cleanup = createCleanup({ rules: [{ id: 't', label: 'Teste', root: () => root }], bin: {}, trash: createTrash({ bin: {}, store: memoryStore() }) });

  const plan = await cleanup.preview({}, { signal: aborted() });

  assert.equal(plan.cancelled, true);
  assert.equal(plan.categories[0].partial, true);
  assert.equal(plan.categories[0].files, 0);
});

test('num disco inteiro, uma pasta lida pela metade não oferece arquivos', async (context) => {
  const root = await fixture(context);
  await writeFile(join(root, 'dentro', 'd.bin'), 'x');
  // Room for the three top entries and one file inside the folder.
  const tree = await buildTree(root, 'Teste', limits({ maxEntries: 4 }));

  assert.ok(tree.files.some((file) => file.relative.startsWith('dentro')));
  assert.ok(!outsidePrograms(tree).files.some((file) => file.relative.startsWith('dentro')));
});

test('o painel cancela a análise em andamento e recusa quem não é ele', async (context) => {
  let seen;
  const cleanup = {
    preview: (body, { signal }) => new Promise((resolve) => {
      seen = signal;
      signal.addEventListener('abort', () => resolve({ cancelled: true }));
    }),
  };
  const server = localServer({ cleanup, token: 'abc' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const call = (path, token = 'abc') => fetch(origin + path, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Nitido-Token': token }, body: '{}',
  });

  const idle = await (await call('/api/progress/cancel')).json();
  const running = call('/api/cleanup/preview');
  while (!seen) await new Promise((resolve) => setTimeout(resolve, 10));
  const stranger = await call('/api/progress/cancel', 'errado');
  assert.equal(seen.aborted, false);
  const own = await (await call('/api/progress/cancel')).json();

  assert.deepEqual(idle, { cancelled: false });
  assert.equal(stranger.status, 403);
  assert.deepEqual(own, { cancelled: true });
  assert.deepEqual(await (await running).json(), { cancelled: true });
});
