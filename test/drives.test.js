import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createDiskMap } from '../src/diskmap.js';
import { driveRoots, listDrives } from '../src/drives.js';

test('oferece todas as letras menos a do Windows', () => {
  const roots = driveRoots('C:');
  assert.equal(roots.length, 25);
  assert.ok(!roots.some((area) => area.id === 'drive-c'));
  const d = roots.find((area) => area.id === 'drive-d');
  assert.deepEqual([d.label, d.path(), d.drive], ['Disco D:', 'D:\\', true]);
});

test('lê os discos presentes sem incluir o do Windows', { skip: process.platform !== 'win32' }, async () => {
  for (const drive of await listDrives()) {
    assert.match(drive.id, /^drive-[a-z]$/);
    assert.notEqual(drive.letter + ':', process.env.SystemDrive);
    assert.ok(drive.total >= drive.free);
  }
});

test('em um disco inteiro não oferece o que está dentro de programas', async (t) => {
  // A test folder stands in for the drive.
  const drive = await mkdtemp(join(tmpdir(), 'nitido-disco-'));
  t.after(() => rm(drive, { recursive: true, force: true }));
  const put = async (name) => {
    await mkdir(join(drive, name, '..'), { recursive: true });
    await writeFile(join(drive, name), Buffer.alloc(2 * 1024 * 1024, 3));
  };
  for (const name of ['solto.bin', 'filmes/viagem.bin', 'Jogo/jogo.exe', 'Jogo/dados/mapa.pak', 'SteamLibrary/x/y.bin',
    'System Volume Information/z.bin', '$RECYCLE.BIN/w.bin']) await put(name);
  const map = createDiskMap({
    roots: [{ id: 'drive-z', label: 'Disco Z:', path: () => drive, drive: true }],
    drives: async () => [{ id: 'drive-z', letter: 'Z', removable: false, total: 10, free: 5 }, { id: 'drive-q', letter: 'Q' }],
    bin: { move: async () => [] }, minLargeBytes: 1024, minDuplicateBytes: 1024,
  });
  assert.deepEqual((await map.areas()).drives.map((item) => item.id), ['drive-z']);
  const root = await map.scan({ rootId: 'drive-z' });
  assert.equal(root.files, 5);
  const large = await map.large({ scanId: root.scanId, minimumBytes: 1024 * 1024, minimumAgeDays: 0 });
  assert.deepEqual(large.files.map((file) => file.path.replaceAll('\\', '/')).sort(), ['filmes/viagem.bin', 'solto.bin']);
  const copies = await map.duplicates({ scanId: root.scanId });
  assert.equal(copies.groups[0].files.length, 2);
});
