import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { scanArea, volumeUsage } from '../src/storage.js';

const now = Date.now();

async function fixture(testContext) {
  const root = await mkdtemp(join(tmpdir(), 'nitido-test-'));
  testContext.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('mede arquivos, calcula estimativa e ordena tamanhos', async (context) => {
  const root = await fixture(context);
  const folder = join(root, 'internos');
  const oldFile = join(folder, 'antigo.bin');
  await mkdir(folder);
  await writeFile(oldFile, Buffer.alloc(54));
  await writeFile(join(root, 'recente.bin'), Buffer.alloc(120));
  const oldDate = new Date(now - 8 * 24 * 60 * 60 * 1000);
  await utimes(oldFile, oldDate, oldDate);

  const result = await scanArea({ label: 'Temporários', path: () => root, candidate: true }, { now });
  assert.equal(result.files, 2);
  assert.equal(result.bytes, 174);
  assert.equal(result.candidateFiles, 1);
  assert.equal(result.candidateBytes, 54);
  assert.equal(result.partial, false);
  assert.deepEqual(result.largest.map(({ relative, candidate }) => [relative, candidate]), [
    ['recente.bin', false],
    [join('internos', 'antigo.bin'), true],
  ]);

  const downloads = await scanArea({ label: 'Downloads', path: () => root }, { now });
  assert.equal(downloads.candidateBytes, 0);
  assert.equal(downloads.minimumCandidateAgeDays, null);
});

test('não atravessa links nem aceita uma raiz que seja link', async (context) => {
  const root = await fixture(context);
  const area = join(root, 'area');
  const outside = join(root, 'fora');
  await mkdir(area);
  await mkdir(outside);
  await writeFile(join(outside, 'nao-ler.bin'), Buffer.alloc(1024));
  const alias = join(area, 'atalho');
  await symlink(outside, alias, process.platform === 'win32' ? 'junction' : 'dir');

  const scan = await scanArea({ label: 'Área', path: () => area });
  assert.equal(scan.links, 1);
  assert.equal(scan.bytes, 0);
  await assert.rejects(scanArea({ label: 'Atalho', path: () => alias }), /indisponível/);
});

test('declara varredura parcial quando chega ao limite', async (context) => {
  const root = await fixture(context);
  await writeFile(join(root, 'a.txt'), 'A');
  await writeFile(join(root, 'b.txt'), 'B');
  const scan = await scanArea({ label: 'Área', path: () => root }, { maxEntries: 1 });
  assert.equal(scan.partial, true);
  assert.equal(scan.files, 1);
  assert.equal(scan.bytes, 1);
});

test('consulta o volume pelo caminho do perfil', async (context) => {
  const volume = await volumeUsage(await fixture(context));
  assert.ok(volume.totalBytes > 0);
  assert.ok(volume.freeBytes >= 0 && volume.freeBytes <= volume.totalBytes);
});
