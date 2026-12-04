import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, toNamespacedPath } from 'node:path';
import { test } from 'node:test';
import { createDiskMap } from '../src/diskmap.js';
import { openInExplorer } from '../src/explorer.js';

async function fixture(context) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-map-test-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'area');
  const outside = join(base, 'fora');
  await mkdir(join(root, 'videos', 'antigos'), { recursive: true });
  await mkdir(join(root, 'docs'));
  await mkdir(outside);
  await writeFile(join(root, 'videos', 'antigos', 'filme.bin'), Buffer.alloc(5000, 1));
  await writeFile(join(root, 'videos', 'copia.bin'), Buffer.alloc(5000, 1));
  await writeFile(join(root, 'docs', 'mesmo-tamanho.bin'), Buffer.alloc(5000, 2));
  await writeFile(join(root, 'docs', 'nota.txt'), 'oi');
  await writeFile(join(outside, 'externo.bin'), Buffer.alloc(9000));
  await symlink(outside, join(root, 'atalho'), 'junction');
  return { base, root, outside };
}

function service(root, extra = {}) {
  return createDiskMap({
    roots: [{ id: 'area', label: 'Área de teste', path: () => root }],
    minDuplicateBytes: 1,
    open: async () => {},
    ...extra,
  });
}

test('soma pastas, ordena pelas maiores e navega por identificadores', async (context) => {
  const { root } = await fixture(context);
  const map = service(root);
  const top = await map.scan({ rootId: 'area' });
  assert.equal(top.bytes, 15002);
  assert.equal(top.files, 4);
  assert.deepEqual(top.folders.map((folder) => [folder.name, folder.bytes]), [['videos', 10000], ['docs', 5002]]);
  assert.equal(top.links, 1);
  const videos = await map.view({ nodeId: top.folders[0].id });
  assert.equal(videos.path, 'videos');
  assert.deepEqual(videos.folders.map((folder) => folder.name), ['antigos']);
  assert.deepEqual(videos.largestFiles.map((file) => file.name), ['copia.bin']);
  assert.equal(videos.parentId, top.id);
});

test('recusa áreas e identificadores desconhecidos', async (context) => {
  const { root, outside } = await fixture(context);
  const map = service(root);
  await assert.rejects(map.scan({ rootId: outside }), /Área indisponível/);
  await assert.rejects(map.view({ nodeId: outside }), /Mapeie novamente/);
  await assert.rejects(map.reveal({ itemId: outside }), /Mapeie novamente/);
  await assert.rejects(map.duplicates({ scanId: 'x' }), /Mapeie novamente/);
});

test('declara mapa parcial ao atingir o limite', async (context) => {
  const { root } = await fixture(context);
  const top = await service(root, { maxEntries: 2 }).scan({ rootId: 'area' });
  assert.equal(top.partial, true);
});

test('confirma duplicados pelo conteúdo e não conta vínculos como cópia', async (context) => {
  const { root } = await fixture(context);
  await link(join(root, 'docs', 'nota.txt'), join(root, 'docs', 'vinculo.txt'));
  const map = service(root);
  const top = await map.scan({ rootId: 'area' });
  const result = await map.duplicates({ scanId: top.scanId });
  assert.equal(result.groups.length, 1);
  assert.deepEqual(result.groups[0].files.map((file) => file.path).sort(),
    [join('videos', 'antigos', 'filme.bin'), join('videos', 'copia.bin')].sort());
  assert.equal(result.groups[0].extraBytes, 5000);
});

test('compara o arquivo inteiro, não apenas o começo', async (context) => {
  const { root } = await fixture(context);
  const first = Buffer.alloc(200000, 7);
  const second = Buffer.from(first);
  second[199999] = 8;
  await writeFile(join(root, 'um.dat'), first);
  await writeFile(join(root, 'dois.dat'), second);
  const map = service(root);
  const top = await map.scan({ rootId: 'area' });
  const result = await map.duplicates({ scanId: top.scanId });
  assert.ok(result.groups.every((group) => group.files.every((file) => !file.path.endsWith('.dat'))));
});

test('abre no Explorador apenas itens mapeados que continuam no lugar', async (context) => {
  const { root, outside } = await fixture(context);
  const opened = [];
  const map = service(root, { open: async (target) => opened.push(target) });
  const top = await map.scan({ rootId: 'area' });
  const videos = await map.view({ nodeId: top.folders[0].id });
  await map.reveal({ itemId: videos.largestFiles[0].id });
  await map.reveal({ itemId: videos.id });
  assert.deepEqual(opened.map((target) => [target.path.endsWith('copia.bin') || target.path.endsWith('videos'), target.folder]),
    [[true, false], [true, true]]);

  await rm(join(root, 'videos'), { recursive: true });
  await symlink(outside, join(root, 'videos'), 'junction');
  await assert.rejects(map.reveal({ itemId: videos.id }), /mudou/);
  assert.equal(opened.length, 2);
});

test('não abre nomes que o Windows redirecionaria para um arquivo vizinho', async (context) => {
  const { root } = await fixture(context);
  await writeFile(join(root, 'setup.exe'), 'x');
  const dotted = toNamespacedPath(join(root, 'setup.exe')) + '.';
  await mkdir(dotted);
  context.after(() => rm(dotted, { recursive: true, force: true }));
  const opened = [];
  const map = service(root, { open: async (target) => opened.push(target) });
  const top = await map.scan({ rootId: 'area' });
  const folder = top.folders.find((item) => item.name === 'setup.exe.');
  await assert.rejects(map.reveal({ itemId: folder.id }), /não pode ser aberto/);
  assert.equal(opened.length, 0);
  await assert.rejects(openInExplorer({ path: join(root, 'setup.exe.'), folder: true }), /indisponível/);
});

test('um par grande demais não impede achar os duplicados menores', async (context) => {
  const { root } = await fixture(context);
  await writeFile(join(root, 'grande-1'), Buffer.alloc(600000, 3));
  await writeFile(join(root, 'grande-2'), Buffer.alloc(600000, 3));
  const map = service(root, { maxDuplicateBytes: 400000 });
  const top = await map.scan({ rootId: 'area' });
  const result = await map.duplicates({ scanId: top.scanId });
  assert.equal(result.partial, true);
  assert.deepEqual(result.groups.map((group) => group.bytes), [5000]);
});

test('limita a quantidade de grupos e de cópias exibidas', async (context) => {
  const { root } = await fixture(context);
  for (let index = 0; index < 55; index += 1) await writeFile(join(root, 'repetido-' + index), 'igual-igual');
  const map = service(root);
  const top = await map.scan({ rootId: 'area' });
  const result = await map.duplicates({ scanId: top.scanId });
  const repeated = result.groups.find((group) => group.bytes === 11);
  assert.equal(repeated.files.length, 20);
  assert.equal(repeated.omittedFiles, 35);
  assert.equal(repeated.extraBytes, 11 * 54);
});
