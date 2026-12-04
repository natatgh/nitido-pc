import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLeftovers } from '../src/leftovers.js';
import { createTrash } from '../src/trash.js';

const day = 24 * 60 * 60 * 1000;
const exists = (path) => stat(path).then(() => true, () => false);

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'nitido-restos-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const area = join(home, 'Local');
  const bin = join(home, 'lixeira');
  await mkdir(bin, { recursive: true });
  const put = async (name, content = 'x'.repeat(100)) => {
    await mkdir(join(area, name, '..'), { recursive: true });
    await writeFile(join(area, name), content);
  };
  await put('JogoApagado/config/dados.bin', 'y'.repeat(500));
  await put('JogoApagado/log.txt');
  await put('Outro App Sumido/a.txt');
  await put('JogoComProgresso/Saved/um.dat');
  await put('FerramentaLogada/hub-token.json');
  for (const name of ['Editor Bom/a', 'Fabricante/a', 'PastaDoLocal/a', 'Portatil/a', 'Microsoft/a', '.ssh/a', 'MinhaWallet/a']) await put(name);
  const fakeBin = {
    move: async (entries) => Promise.all(entries.map(async (entry) => {
      const binPath = join(bin, entry.id);
      await rename(entry.path, binPath);
      return { id: entry.id, ok: true, binPath };
    })),
    restore: async ({ binPath, originalPath }) => {
      await rename(binPath, originalPath);
      return { ok: true };
    },
  };
  const trash = createTrash({ bin: fakeBin });
  const later = Date.now() + 200 * day;
  const leftovers = createLeftovers({
    areas: [{ id: 'local', label: 'Local', path: () => area, within: () => home }],
    installed: async () => [
      { name: 'Editor Bom 3', publisher: 'Fabricante Ltda' },
      { name: 'Outra coisa', location: 'C:\\Jogos\\PastaDoLocal\\bin' },
    ],
    folders: async () => ['Portatil'],
    bin: fakeBin, trash, now: () => later,
  });
  return { area, leftovers, trash, later, put };
}

test('aponta só pastas antigas que nenhum programa instalado reclama', async (t) => {
  const { leftovers } = await fixture(t);
  const found = await leftovers.find();
  assert.deepEqual(found.folders.map((folder) => [folder.name, folder.files, folder.bytes]),
    [['JogoApagado', 2, 600], ['Outro App Sumido', 1, 100]]);
});

test('pasta mexida há pouco não é resto', async (t) => {
  const { leftovers, area, later } = await fixture(t);
  await utimes(join(area, 'JogoApagado', 'log.txt'), new Date(later), new Date(later));
  assert.deepEqual((await leftovers.find()).folders.map((folder) => folder.name), ['Outro App Sumido']);
});

test('envia à Lixeira, restaura e deixa inteira a pasta que mudou', async (t) => {
  const { leftovers, trash, area, put } = await fixture(t);
  const found = await leftovers.find();
  const ids = found.folders.map((folder) => folder.id);
  for (const folderIds of [[], ['x'], [ids[0], ids[0]]]) {
    await assert.rejects(leftovers.remove({ scanId: found.scanId, folderIds }), /seleção/);
  }
  await put('Outro App Sumido/novo.txt');
  const result = await leftovers.remove({ scanId: found.scanId, folderIds: ids });
  assert.equal(result.moved, 2);
  assert.equal(result.skippedCount, 1);
  assert.equal(await exists(join(area, 'JogoApagado', 'log.txt')), false);
  assert.equal(await exists(join(area, 'Outro App Sumido', 'a.txt')), true);
  await assert.rejects(leftovers.remove({ scanId: found.scanId, folderIds: ids }), /Procure novamente/);

  const { items } = await trash.list();
  await trash.restoreBatch({ batchId: items[0].batchId }).catch(() => {});
  await trash.restore({ itemId: items[0].id }).catch(() => {});
  assert.equal(await exists(items[0].path), true);
});

test('o tempo parado vem do filtro escolhido', async (t) => {
  const { leftovers } = await fixture(t);
  assert.equal((await leftovers.find({ days: 180 })).folders.length, 2);
  assert.equal((await leftovers.find({ days: 365 })).folders.length, 0);
  await assert.rejects(leftovers.find({ days: 1 }), /Filtro/);
});

test('sem a lista de programas nada é apontado', async () => {
  const leftovers = createLeftovers({ areas: [], installed: async () => { throw new Error('x'); } });
  await assert.rejects(leftovers.find(), /nada é apontado/);
});
