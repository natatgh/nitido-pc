import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { begin, note, progressReader, read, sample } from '../src/progress.js';
import { buildTree } from '../src/tree.js';
import { readable } from '../src/winget.js';

test('guarda as últimas linhas da tarefa atual, numeradas sem repetir', () => {
  begin('work');
  for (let index = 0; index < 100; index += 1) note('work', 'linha ' + index);
  const { lines } = read('work');
  assert.equal(lines.length, 60);
  assert.equal(lines.at(-1).text, 'linha 99');
  assert.equal(read('work', lines.at(-2).n).lines.length, 1);
  begin('work');
  assert.equal(read('work').lines.length, 0);
  note('work', 'x'.repeat(500));
  assert.equal(read('work').lines[0].text.length, 160);
  assert.ok(read('work').lines[0].n > lines.at(-1).n);
});

test('passos rápidos viram poucas linhas, com o total sempre em dia', () => {
  begin('work');
  let total = 0;
  for (; total < 1000; total += 1) sample('work', () => 'passo', () => total + ' feitos');
  assert.equal(read('work').lines.length, 1);
  assert.equal(read('work').live, '1000 feitos');
});

test('o mapa informa as pastas que está lendo de verdade', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'nitido-andamento-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'dentro'));
  await writeFile(join(folder, 'dentro', 'a.bin'), 'x'.repeat(2048));
  begin('work');
  await buildTree(folder, 'Pasta de teste', { maxEntries: 100, deadline: Date.now() + 5000 });
  assert.equal(read('work').lines[0].text, 'lendo Pasta de teste');
  assert.equal(read('work').live, '1 arquivo · 2 KB medidos');
});

test('o painel só lê os canais publicados', async () => {
  note('segredo', 'x');
  assert.deepEqual(await progressReader.read({ channel: 'segredo' }), { lines: [], live: '' });
  assert.deepEqual(await progressReader.read(), { lines: [], live: '' });
});

test('mostra o texto do winget sem os giros e com a barra à parte', () => {
  const printed = '\r   - \r   \\ \rEncontrado 7-Zip [7zip.7zip]\r\n  ██████▒▒▒▒  1024 KB / 1.50 MB\r\n------\r\n';
  assert.deepEqual(readable(printed), { lines: ['Encontrado 7-Zip [7zip.7zip]'], progress: '1024 KB / 1.50 MB' });
});
