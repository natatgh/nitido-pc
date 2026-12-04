import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { createDiskMap } from '../src/diskmap.js';
import { createTrash, fileStore } from '../src/trash.js';

async function fixture(context) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-trash-test-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'area');
  const binFolder = join(base, 'lixeira');
  await mkdir(root);
  await mkdir(binFolder);
  const bin = {
    async move(entries) {
      return Promise.all(entries.map(async (entry) => {
        const binPath = join(binFolder, entry.id);
        await rename(entry.path, binPath);
        return { id: entry.id, ok: true, binPath };
      }));
    },
    async restore({ binPath, originalPath }) {
      await rename(binPath, originalPath);
      return { ok: true };
    },
  };
  return { base, root, bin, ledger: join(base, 'dados', 'historico.json') };
}

const rule = (root) => ({ id: 'temp', label: 'Temporários', root: () => root });
const later = () => Date.now() + 8 * 24 * 60 * 60 * 1000;

async function cleanOne({ root, bin, ledger }) {
  const trash = createTrash({ bin, store: fileStore(ledger) });
  const cleanup = createCleanup({ rules: [rule(root)], bin, trash, now: later });
  const plan = await cleanup.preview();
  await cleanup.execute({ planId: plan.planId, itemIds: [plan.categories[0].items[0].id] });
}

test('lembra o que foi movido depois de reiniciar e restaura', async (context) => {
  const setup = await fixture(context);
  await writeFile(join(setup.root, 'a.tmp'), 'volta');
  await cleanOne(setup);

  const trash = createTrash({ bin: setup.bin, store: fileStore(setup.ledger) });
  createCleanup({ rules: [rule(setup.root)], bin: setup.bin, trash });
  const [item] = (await trash.list()).items;
  assert.equal(item.name, 'a.tmp');
  assert.equal(item.available, true);
  await trash.restore({ itemId: item.id });
  assert.equal(await readFile(join(setup.root, 'a.tmp'), 'utf8'), 'volta');
  assert.deepEqual((await trash.list()).items, []);
});

test('não restaura registro adulterado para fora da área', async (context) => {
  const setup = await fixture(context);
  await writeFile(join(setup.root, 'a.tmp'), 'x');
  await cleanOne(setup);
  const saved = JSON.parse(await readFile(setup.ledger, 'utf8'));
  saved[0].originalPath = join(setup.base, 'fora.tmp');
  await writeFile(setup.ledger, JSON.stringify(saved));

  const trash = createTrash({ bin: setup.bin, store: fileStore(setup.ledger) });
  createCleanup({ rules: [rule(setup.root)], bin: setup.bin, trash });
  const [item] = (await trash.list()).items;
  await assert.rejects(trash.restore({ itemId: item.id }), /mudou/);
  await assert.rejects(readFile(join(setup.base, 'fora.tmp')));
});

test('registro corrompido não impede o uso', async (context) => {
  const setup = await fixture(context);
  await mkdir(join(setup.base, 'dados'));
  await writeFile(setup.ledger, '{quebrado');
  assert.deepEqual((await createTrash({ bin: setup.bin, store: fileStore(setup.ledger) }).list()).items, []);
});

async function duplicates(context) {
  const setup = await fixture(context);
  for (const name of ['um.bin', 'dois.bin', 'tres.bin']) await writeFile(join(setup.root, name), 'mesmo conteudo');
  const trash = createTrash({ bin: setup.bin });
  const map = createDiskMap({
    roots: [{ id: 'area', label: 'Área', path: () => setup.root }],
    bin: setup.bin, trash, minDuplicateBytes: 1, open: async () => {},
  });
  const top = await map.scan({ rootId: 'area' });
  const found = await map.duplicates({ scanId: top.scanId });
  return { ...setup, trash, map, scanId: top.scanId, files: found.groups[0].files };
}

test('envia cópias à Lixeira e permite restaurar', async (context) => {
  const { map, scanId, files, trash, root } = await duplicates(context);
  const result = await map.remove({ scanId, itemIds: [files[0].id, files[1].id] });
  assert.equal(result.moved.length, 2);
  await assert.rejects(readFile(join(root, files[0].path)));
  assert.equal(await readFile(join(root, files[2].path), 'utf8'), 'mesmo conteudo');
  await trash.restore({ itemId: result.moved[0].id });
  assert.equal(await readFile(join(root, result.moved[0].name), 'utf8'), 'mesmo conteudo');
});

test('nunca remove todas as cópias nem aceita seleção inventada', async (context) => {
  const { map, scanId, files } = await duplicates(context);
  await assert.rejects(map.remove({ scanId, itemIds: files.map((file) => file.id) }), /ao menos uma/);
  await assert.rejects(map.remove({ scanId, itemIds: ['x'] }), /seleção/);
  await assert.rejects(map.remove({ scanId: 'x', itemIds: [files[0].id] }), /Procure novamente/);
});

test('mantém a cópia se a que ficaria mudou depois da busca', async (context) => {
  const { map, scanId, files, root } = await duplicates(context);
  for (const file of files.slice(1)) await writeFile(join(root, file.path), 'agora diferente');
  const result = await map.remove({ scanId, itemIds: [files[0].id] });
  assert.equal(result.moved.length, 0);
  assert.match(result.skipped[0].reason, /idêntica/);
  assert.equal(await readFile(join(root, files[0].path), 'utf8'), 'mesmo conteudo');
});
