import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createDiskMap } from '../src/diskmap.js';
import { createTrash } from '../src/trash.js';

const megabyte = 1024 ** 2;

/** Test folders stand in for the profile and for two other drives. */
async function fixture(context) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'nitido-todos-')));
  context.after(() => rm(base, { recursive: true, force: true }));
  const put = async (name, size) => {
    await mkdir(dirname(join(base, name)), { recursive: true });
    await writeFile(join(base, name), Buffer.alloc(size * megabyte, 1));
  };
  await put('perfil/Videos/aula.bin', 5);
  await put('perfil/AppData/programa.bin', 9);
  await put('z/filmes/viagem.bin', 4);
  await put('z/Jogo/jogo.exe', 1);
  await put('z/Jogo/dados.pak', 8);
  await put('y/foto.bin', 3);
  return base;
}

function service(base, { present = ['z', 'y'], drives } = {}) {
  const sent = [];
  const opened = [];
  const bin = {
    move: async (entries) => {
      sent.push(...entries);
      return entries.map(({ id }) => ({ id, ok: true, binPath: join(base, '$R' + id) }));
    },
  };
  const trash = createTrash({ bin });
  const drive = (letter) => ({ id: 'drive-' + letter, label: 'Disco ' + letter.toUpperCase() + ':', path: () => join(base, letter), drive: true });
  const map = createDiskMap({
    roots: [{ id: 'profile', label: 'Perfil inteiro', path: () => join(base, 'perfil') }, drive('z'), drive('y')],
    drives: drives || (async () => present.map((letter) => ({ id: 'drive-' + letter, letter: letter.toUpperCase(), removable: letter === 'y' }))),
    bin, trash, minLargeBytes: megabyte, open: async (target) => { opened.push(target); },
  });
  return { map, trash, sent, opened };
}

const everything = (map, scanId) => map.large({ scanId, minimumBytes: megabyte, minimumAgeDays: 0 });
const states = (view) => view.parts.map((part) => [part.label, part.state]);

test('mede o perfil e os outros discos em um resultado só', async (context) => {
  const base = await fixture(context);
  const { map, opened } = service(base);
  const view = await map.scan({ rootId: 'all' });
  assert.equal(view.name, 'Todos os discos');
  assert.deepEqual([view.files, view.bytes, view.partial, view.cancelled], [6, 30 * megabyte, false, false]);
  assert.deepEqual(view.folders.map((folder) => folder.name), ['Seu perfil', 'Disco Z:', 'Disco Y:']);
  assert.deepEqual(states(view), [['Seu perfil', 'complete'], ['Disco Z:', 'complete'], ['Disco Y:', 'complete']]);

  const z = await map.view({ nodeId: view.folders[1].id });
  assert.deepEqual([z.name, z.path, z.parentId], ['Disco Z:', '', view.id]);
  const filmes = await map.view({ nodeId: z.folders.find((folder) => folder.name === 'filmes').id });
  assert.deepEqual([filmes.path, filmes.parentId], ['Disco Z: · filmes', z.id]);
  await map.reveal({ itemId: filmes.id });
  assert.deepEqual(opened, [{ path: join(base, 'z', 'filmes'), folder: true }]);
});

test('junta os grandes de todos, com o caminho completo e sem o que é de programas', async (context) => {
  const base = await fixture(context);
  const { map } = service(base);
  const { scanId } = await map.scan({ rootId: 'all' });
  const result = await everything(map, scanId);
  assert.deepEqual(result.files.map((file) => [file.path, Boolean(file.removable)]), [
    [join(base, 'perfil', 'Videos', 'aula.bin'), false],
    [join(base, 'z', 'filmes', 'viagem.bin'), false],
    [join(base, 'y', 'foto.bin'), true],
  ]);
  assert.equal(result.totalBytes, 12 * megabyte);
});

test('envia de discos diferentes como uma limpeza só, cada arquivo pela regra do seu disco', async (context) => {
  const base = await fixture(context);
  const { map, trash, sent } = service(base);
  const { scanId } = await map.scan({ rootId: 'all' });
  const { files } = await everything(map, scanId);
  const result = await map.removeLarge({ scanId, itemIds: files.map((file) => file.id) });
  assert.equal(result.moved.length, 3);
  assert.deepEqual(result.moved.map((item) => item.name).sort(), files.map((file) => file.path).sort());
  assert.deepEqual(sent.map((entry) => entry.root).sort(), ['perfil', 'y', 'z'].map((name) => join(base, name)).sort());
  assert.ok(sent.every((entry) => entry.path.startsWith(entry.root)));
  const history = (await trash.list()).items;
  assert.equal(new Set(history.map((item) => item.batchId)).size, 1);
  assert.deepEqual([...new Set(history.map((item) => item.label))], ['Todos os discos']);
});

test('um disco retirado depois da busca fica de fora e os outros seguem', async (context) => {
  const base = await fixture(context);
  const { map, sent } = service(base);
  const { scanId } = await map.scan({ rootId: 'all' });
  const { files } = await everything(map, scanId);
  await rm(join(base, 'z'), { recursive: true });
  const result = await map.removeLarge({ scanId, itemIds: files.map((file) => file.id) });
  assert.equal(result.moved.length, 2);
  assert.deepEqual(result.skipped.map((item) => item.name), [join(base, 'z', 'filmes', 'viagem.bin')]);
  assert.match(result.skipped[0].reason, /não está mais disponível/);
  assert.ok(!sent.some((entry) => entry.root === join(base, 'z')));
});

test('recusa uma seleção que não veio da busca', async (context) => {
  const { map, sent } = service(await fixture(context));
  const { scanId } = await map.scan({ rootId: 'all' });
  const { files } = await everything(map, scanId);
  for (const itemIds of [[], ['inventado'], [files[0].id, files[0].id]]) {
    await assert.rejects(map.removeLarge({ scanId, itemIds }), /não corresponde/);
  }
  assert.equal(sent.length, 0);
});

test('um disco que não abre marca o resultado como parcial e diz qual foi', async (context) => {
  const base = await fixture(context);
  await rm(join(base, 'y'), { recursive: true });
  const { map } = service(base);
  const view = await map.scan({ rootId: 'all' });
  assert.equal(view.partial, true);
  assert.deepEqual(states(view), [['Seu perfil', 'complete'], ['Disco Z:', 'complete'], ['Disco Y:', 'unavailable']]);
});

test('cancelado, o resultado é parcial e lista o que não foi lido', async (context) => {
  const { map } = service(await fixture(context));
  const view = await map.scan({ rootId: 'all' }, { signal: AbortSignal.abort() });
  assert.deepEqual([view.cancelled, view.partial, view.files], [true, true, 0]);
  assert.ok(view.parts.every((part) => part.state === 'unread'));
});

test('só entram os discos presentes; sem conseguir listá-los, não finge que mediu todos', async (context) => {
  const base = await fixture(context);
  const view = await service(base, { present: ['z'] }).map.scan({ rootId: 'all' });
  assert.deepEqual(view.parts.map((part) => part.label), ['Seu perfil', 'Disco Z:']);
  const broken = service(base, { drives: async () => { throw new Error('sem resposta'); } });
  await assert.rejects(broken.map.scan({ rootId: 'all' }), /listar os discos/);
});

test('a busca de cópias continua olhando uma área por vez', async (context) => {
  const { map } = service(await fixture(context));
  const { scanId } = await map.scan({ rootId: 'all' });
  await assert.rejects(map.duplicates({ scanId }), /uma área por vez/);
});
