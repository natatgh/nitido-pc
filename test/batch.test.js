import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { windowsBin } from '../src/recycle.js';
import { createTrash } from '../src/trash.js';

const later = () => Date.now() + 8 * 24 * 60 * 60 * 1000;
const names = ['a.tmp', 'b.tmp', 'c.tmp', 'd.tmp', 'e.tmp'];

async function folder(context) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'nitido-lote-')));
  context.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

async function setup(context, options = {}) {
  const base = await folder(context);
  const root = await mkdtemp(join(base, 'area-'));
  const binFolder = await mkdtemp(join(base, 'lixeira-'));
  for (const [index, name] of names.entries()) await writeFile(join(root, name), 'x'.repeat(index + 1));
  const restoreOne = async ({ binPath, originalPath }) => {
    await rename(binPath, originalPath);
    return { ok: true };
  };
  const bin = {
    async move(entries) {
      return Promise.all(entries.map(async (entry) => {
        const binPath = join(binFolder, entry.id);
        await rename(entry.path, binPath);
        return { id: entry.id, ok: true, binPath };
      }));
    },
    restore: restoreOne,
    restoreMany: async (items) => Promise.all(items.map(async (item) => ({ id: item.id, ...await restoreOne(item) }))),
  };
  const trash = createTrash({ bin, restorePerRequest: options.restorePerRequest });
  const cleanup = createCleanup({
    rules: [{ id: 'temp', label: 'Teste', root: () => root }], bin, trash, now: later, maxItems: 2,
    maxSelection: options.maxSelection,
  });
  return { root, trash, cleanup, bin, plan: await cleanup.preview() };
}

const remaining = async (root) => (await readdir(root)).sort();

test('limpa a categoria inteira, inclusive o que não aparece na lista', async (context) => {
  const { cleanup, plan, root } = await setup(context);
  assert.equal(plan.categories[0].items.length, 2);

  const result = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });

  assert.equal(result.moved.length, 5);
  assert.equal(result.remaining, 0);
  assert.deepEqual(await remaining(root), []);
});

test('não repete um arquivo marcado dentro da categoria inteira', async (context) => {
  const { cleanup, plan } = await setup(context);
  const result = await cleanup.execute({
    planId: plan.planId, categoryIds: ['temp'], itemIds: [plan.categories[0].items[0].id],
  });
  assert.equal(result.selected.files, 5);
});

test('recusa categoria inventada, repetida ou seleção vazia', async (context) => {
  const { cleanup, plan, root } = await setup(context);
  for (const selection of [{ categoryIds: ['outra'] }, { categoryIds: ['temp', 'temp'] }, { categoryIds: 'temp' }, {}]) {
    await assert.rejects(cleanup.execute({ planId: plan.planId, ...selection }), /seleção/);
  }
  assert.deepEqual(await remaining(root), names);
});

test('uma rodada tem limite e informa o que ficou de fora', async (context) => {
  const { cleanup, plan, root } = await setup(context, { maxSelection: 3 });
  const result = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });
  assert.deepEqual([result.moved.length, result.remaining], [3, 2]);
  assert.equal((await remaining(root)).length, 2);
});

test('restaura tudo de uma limpeza de uma vez', async (context) => {
  const { cleanup, plan, root, trash } = await setup(context);
  const { batchId } = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });
  assert.ok((await trash.list()).items.every((item) => item.batchId === batchId));

  const result = await trash.restoreBatch({ batchId });

  assert.deepEqual([result.restored, result.skipped, result.remaining], [5, [], 0]);
  assert.deepEqual(await remaining(root), names);
  assert.deepEqual((await trash.list()).items, []);
});

test('restaurar tudo não sobrescreve e mantém no histórico o que não voltou', async (context) => {
  const { cleanup, plan, root, trash } = await setup(context);
  const { batchId } = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });
  await writeFile(join(root, 'c.tmp'), 'novo');

  const result = await trash.restoreBatch({ batchId });

  assert.equal(result.restored, 4);
  assert.match(result.skipped[0].reason, /Já existe/);
  assert.equal(await readFile(join(root, 'c.tmp'), 'utf8'), 'novo');
  assert.deepEqual((await trash.list()).items.map((item) => item.name), ['c.tmp']);
});

test('restaura em partes e pula o que já falhou', async (context) => {
  const { cleanup, plan, root, trash } = await setup(context, { restorePerRequest: 2 });
  const { batchId } = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });
  await writeFile(join(root, 'e.tmp'), 'novo');
  let skip = 0;
  let result;
  do {
    result = await trash.restoreBatch({ batchId, skip });
    skip += result.skipped.length;
  } while (result.remaining);

  assert.equal(skip, 1);
  assert.deepEqual(await remaining(root), names);
});

test('sem resposta do Windows, para sem marcar como falha e permite tentar de novo', async (context) => {
  const { cleanup, plan, root, trash, bin } = await setup(context);
  const { batchId } = await cleanup.execute({ planId: plan.planId, categoryIds: ['temp'] });
  const complete = bin.restoreMany;
  bin.restoreMany = (items) => complete(items.slice(0, 2));

  const first = await trash.restoreBatch({ batchId });

  assert.deepEqual([first.restored, first.skipped, first.stalled], [2, [], 3]);
  bin.restoreMany = complete;
  assert.equal((await trash.restoreBatch({ batchId })).restored, 3);
  assert.deepEqual(await remaining(root), names);
});

test('numa rodada limitada, o que foi marcado um a um vai primeiro', async (context) => {
  const base = await setup(context, { maxSelection: 1 });
  const chosen = base.plan.categories[0].items[1];
  const result = await base.cleanup.execute({ planId: base.plan.planId, categoryIds: ['temp'], itemIds: [chosen.id] });
  assert.deepEqual(result.moved.map((item) => item.id), [chosen.id]);
});

test('agrupa registros antigos pelo momento do envio', async () => {
  const record = (id, movedAt) => ({ id, key: 'k', label: 'l', root: 'r', originalPath: id, binPath: id, bytes: 1, movedAt });
  const records = [record('1', '2026-01-01T10:00:00.000Z'), record('2', '2026-01-01T10:00:00.000Z'), record('3', '2026-01-02T10:00:00.000Z')];
  const trash = createTrash({ bin: {}, store: { load: async () => records, save: async () => {} } });
  const batches = (await trash.list()).items.map((item) => item.batchId);
  assert.equal(new Set(batches).size, 2);
  await assert.rejects(trash.restoreBatch({ batchId: 'inexistente' }), /Não há/);
});

test('o Windows restaura vários itens em um só pedido e recusa o adulterado', { skip: process.platform !== 'win32', timeout: 120000 }, async (context) => {
  const root = await folder(context);
  const bin = windowsBin();
  const entries = [];
  for (const name of ['um.tmp', 'dois.tmp', 'tres.tmp']) {
    await writeFile(join(root, name), name);
    const info = await stat(join(root, name));
    entries.push({ id: name, root, path: join(root, name), bytes: info.size, mtimeMs: info.mtimeMs });
  }
  const moved = await bin.move(entries);
  assert.ok(moved.every((answer) => answer.ok), JSON.stringify(moved));
  const items = entries.map((entry, index) => ({ id: entry.id, root, originalPath: entry.path, binPath: moved[index].binPath }));

  const answers = await bin.restoreMany([items[0], { ...items[1], originalPath: join(root, 'outro.tmp') }, items[2]]);

  assert.deepEqual(answers.map((answer) => answer.ok), [true, false, true]);
  assert.equal((await bin.restoreMany([items[1]]))[0].ok, true);
  assert.deepEqual(await remaining(root), ['dois.tmp', 'tres.tmp', 'um.tmp']);
});
