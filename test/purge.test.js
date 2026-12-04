import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { windowsBin } from '../src/recycle.js';
import { createTrash } from '../src/trash.js';

const exists = (path) => lstat(path).then(() => true, () => false);
const sure = { confirm: 'definitivo' };

async function fixture(context, names = ['a.tmp', 'b.tmp', 'c.tmp']) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-apagar-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const binFolder = join(base, 'lixeira');
  await mkdir(binFolder);
  const refused = new Set();
  let emptied = 0;
  const bin = {
    purge: async (items) => Promise.all(items.map(async (item) => {
      if (refused.has(item.id)) return { id: item.id, ok: false };
      await rm(item.binPath);
      return { id: item.id, ok: true };
    })),
    info: async () => ({ items: 7, bytes: 700 }),
    empty: async () => { emptied += 1; await rm(binFolder, { recursive: true }); return { ok: true }; },
  };
  const trash = createTrash({ bin, purgePerRequest: 2 });
  for (const name of names) {
    await writeFile(join(binFolder, name), 'xxxx');
    await trash.record([{ id: name, key: 'k', label: 'Teste', root: base, bytes: 4, originalPath: join(base, name), binPath: join(binFolder, name) }]);
  }
  return { base, binFolder, bin, trash, refused, emptied: () => emptied };
}

const ids = async (trash) => (await trash.list()).items.map((item) => item.id).sort();

test('apagar em definitivo exige confirmação explícita', async (context) => {
  const { trash, binFolder, emptied } = await fixture(context);
  for (const request of [{}, { confirm: true }, { confirm: 'sim' }]) {
    await assert.rejects(trash.purge(request), /Confirme/);
    await assert.rejects(trash.empty(request), /Confirme/);
  }
  assert.equal(await exists(join(binFolder, 'a.tmp')), true);
  assert.equal(emptied(), 0);
});

test('apaga só o que o app enviou, em partes, e mantém no histórico o que falhou', async (context) => {
  const { trash, binFolder, refused } = await fixture(context);
  await writeFile(join(binFolder, 'de-outro-programa'), 'fica');
  refused.add('a.tmp');

  const first = await trash.purge(sure);
  assert.deepEqual([first.deleted, first.bytes, first.failed, first.remaining], [1, 4, 1, 1]);
  const second = await trash.purge({ ...sure, skip: first.failed });
  assert.deepEqual([second.deleted, second.failed, second.remaining], [1, 0, 0]);

  assert.deepEqual(await ids(trash), ['a.tmp']);
  assert.equal(await readFile(join(binFolder, 'de-outro-programa'), 'utf8'), 'fica');
});

test('o que não está mais na Lixeira não é apagado nem esquecido', async (context) => {
  const { trash, binFolder } = await fixture(context, ['a.tmp']);
  await rename(join(binFolder, 'a.tmp'), join(binFolder, 'guardado'));
  await assert.rejects(trash.purge(sure), /Nada/);
  assert.deepEqual(await ids(trash), ['a.tmp']);
});

test('esvaziar a Lixeira inteira limpa o histórico e informa o que havia', async (context) => {
  const { trash, emptied } = await fixture(context);
  assert.deepEqual(await trash.info(), { items: 7, bytes: 700 });
  const result = await trash.empty(sure);
  assert.deepEqual([result.items, result.bytes, result.historySaved, emptied()], [7, 700, true, 1]);
  assert.deepEqual(await ids(trash), []);
});

test('se o Windows não confirmar o esvaziamento, o histórico fica', async (context) => {
  const { trash, bin } = await fixture(context);
  bin.empty = async () => ({ ok: false });
  await assert.rejects(trash.empty(sure), /Windows/);
  assert.equal((await ids(trash)).length, 3);
});

// Uses the real Windows Recycle Bin, only with files created here. The whole bin is never emptied.
test('o Windows só apaga em definitivo o item que confere com o registro da Lixeira', { skip: process.platform !== 'win32', timeout: 90000 }, async (context) => {
  const base = await mkdtemp(join(tmpdir(), 'nitido-purge-win-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const bin = windowsBin();
  const path = join(base, 'descartavel de teste.tmp');
  await writeFile(path, 'descartavel');
  const { mtimeMs } = await lstat(path);
  const [moved] = await bin.move([{ id: 'x', root: base, path, bytes: 11, mtimeMs }]);
  assert.equal(moved.ok, true, JSON.stringify(moved));
  const item = { id: 'x', binPath: moved.binPath, originalPath: path, bytes: 11 };

  const innocent = join(base, '$Rfalso.tmp');
  await writeFile(innocent, 'descartavel');
  const refused = await bin.purge([
    { ...item, id: 'outro-nome', originalPath: join(base, 'outro.tmp') },
    { ...item, id: 'outro-tamanho', bytes: 12 },
    { ...item, id: 'fora-da-lixeira', binPath: innocent },
  ]);
  assert.deepEqual(refused.map((answer) => answer.ok), [false, false, false], JSON.stringify(refused));
  assert.equal(await exists(moved.binPath), true);
  assert.equal(await exists(innocent), true);

  const [purged] = await bin.purge([item]);
  assert.equal(purged.ok, true, JSON.stringify(purged));
  assert.equal(await exists(moved.binPath), false);

  const total = await bin.info();
  assert.ok(Number.isFinite(total.bytes) && Number.isFinite(total.items), JSON.stringify(total));
});
