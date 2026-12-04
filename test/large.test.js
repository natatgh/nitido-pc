import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createDiskMap } from '../src/diskmap.js';
import { createTrash } from '../src/trash.js';

const day = 24 * 60 * 60 * 1000;
// Files made by the test are new, so the clock is moved forward to make them old.
const later = () => Date.now() + 400 * day;

async function fixture(context) {
  const root = await mkdtemp(join(tmpdir(), 'nitido-grandes-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const folder of ['videos', 'AppData', 'OneDrive']) await mkdir(join(root, folder));
  await writeFile(join(root, 'videos', 'filme.bin'), Buffer.alloc(9000, 1));
  await writeFile(join(root, 'videos', 'recente.bin'), Buffer.alloc(7000, 2));
  await writeFile(join(root, 'instalador.bin'), Buffer.alloc(6000, 3));
  await writeFile(join(root, 'pequeno.txt'), 'oi');
  await writeFile(join(root, 'AppData', 'programa.bin'), Buffer.alloc(9000, 4));
  await writeFile(join(root, 'OneDrive', 'nuvem.bin'), Buffer.alloc(9000, 5));
  await writeFile(join(root, 'vinculado.bin'), Buffer.alloc(8000, 6));
  await link(join(root, 'vinculado.bin'), join(root, 'vinculo.bin'));
  const recent = new Date(later() - day);
  await utimes(join(root, 'videos', 'recente.bin'), recent, recent);
  return root;
}

/** Moves nothing: it only answers as the Recycle Bin would. */
function fakeBin(sent) {
  return {
    move: async (entries) => {
      sent.push(...entries);
      return entries.map(({ id }) => ({ id, ok: true, binPath: join(tmpdir(), '$R' + id) }));
    },
  };
}

function service(root, sent = []) {
  const bin = fakeBin(sent);
  const trash = createTrash({ bin });
  const map = createDiskMap({
    roots: [{ id: 'area', label: 'Área de teste', path: () => root }],
    bin, trash, now: later, minLargeBytes: 1000, open: async () => {},
  });
  return { map, trash };
}

async function search(map, filters) {
  const { scanId } = await map.scan({ rootId: 'area' });
  return { scanId, ...await map.large({ scanId, minimumBytes: 5000, minimumAgeDays: 180, ...filters }) };
}

const paths = (result) => result.files.map((file) => file.path);

test('lista os arquivos grandes e parados, do maior para o menor, sem dados de programas ou da nuvem', async (context) => {
  const { map } = service(await fixture(context));
  const result = await search(map);
  assert.deepEqual(paths(result), [join('videos', 'filme.bin'), 'instalador.bin']);
  assert.deepEqual([result.totalFiles, result.totalBytes], [2, 15000]);
  assert.ok(Date.parse(result.files[0].since) < later() - 180 * day);
});

test('sem filtro de idade entram também os recentes; o tamanho mínimo continua valendo', async (context) => {
  const { map } = service(await fixture(context));
  const result = await search(map, { minimumAgeDays: 0 });
  assert.deepEqual(paths(result), [join('videos', 'filme.bin'), join('videos', 'recente.bin'), 'instalador.bin']);
});

test('recusa filtro inválido e mapa desconhecido', async (context) => {
  const { map } = service(await fixture(context));
  const { scanId } = await map.scan({ rootId: 'area' });
  for (const filters of [{ minimumBytes: 1 }, { minimumBytes: '5000' }, { minimumAgeDays: -1 }, { minimumAgeDays: 1.5 }]) {
    await assert.rejects(map.large({ scanId, minimumBytes: 5000, minimumAgeDays: 0, ...filters }), /Filtro/);
  }
  await assert.rejects(map.large({ scanId: 'x', minimumBytes: 5000, minimumAgeDays: 0 }), /Mapeie novamente/);
});

test('envia só o que foi escolhido e guarda no histórico', async (context) => {
  const root = await fixture(context);
  const sent = [];
  const { map, trash } = service(root, sent);
  const result = await search(map);
  const outcome = await map.removeLarge({ scanId: result.scanId, itemIds: [result.files[1].id] });

  assert.deepEqual(sent.map((entry) => entry.path.endsWith('instalador.bin')), [true]);
  assert.deepEqual([outcome.moved.length, outcome.movedBytes, outcome.skipped.length], [1, 6000, 0]);
  assert.deepEqual((await trash.list()).items.map((item) => item.name), ['instalador.bin']);
  await assert.rejects(map.removeLarge({ scanId: result.scanId, itemIds: [result.files[0].id] }), /Procure novamente/);
});

test('não envia arquivo que mudou depois da busca', async (context) => {
  const root = await fixture(context);
  const sent = [];
  const { map } = service(root, sent);
  const result = await search(map);
  await writeFile(join(root, 'instalador.bin'), 'outro conteúdo');
  const outcome = await map.removeLarge({ scanId: result.scanId, itemIds: [result.files[1].id] });

  assert.equal(sent.length, 0);
  assert.match(outcome.skipped[0].reason, /Mudou/);
});

test('só aceita itens que a busca listou', async (context) => {
  const sent = [];
  const { map } = service(await fixture(context), sent);
  const { scanId } = await search(map);
  const all = await map.large({ scanId, minimumBytes: 5000, minimumAgeDays: 0 });
  const unlisted = all.files.find((file) => file.path.endsWith('recente.bin'));
  const { files } = await map.large({ scanId, minimumBytes: 5000, minimumAgeDays: 180 });
  for (const itemIds of [[unlisted.id], [], 'x', [files[0].id, files[0].id]]) {
    await assert.rejects(map.removeLarge({ scanId, itemIds }), /seleção/);
  }
  assert.equal(sent.length, 0);
});
