import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listEligible } from '../src/eligibility.js';

const day = 24 * 60 * 60 * 1000;

test('a prévia conta por motivo o que ficou de fora', async (context) => {
  const base = await mkdtemp(join(tmpdir(), 'nitido-fora-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'area');
  await mkdir(join(base, 'outra'), { recursive: true });
  await mkdir(root);
  await writeFile(join(root, 'velho.tmp'), 'v');
  await writeFile(join(root, 'novo.tmp'), 'n');
  await writeFile(join(root, 'ligado.tmp'), 'l');
  await link(join(root, 'ligado.tmp'), join(base, 'outra', 'ligado.tmp'));
  await symlink(join(base, 'outra'), join(root, 'atalho'), 'junction');
  // Every file is dated ten days ahead of "now" except the one made old.
  const now = Date.now() + 8 * day;
  await utimes(join(root, 'novo.tmp'), new Date(now), new Date(now));

  const scan = await listEligible(root, { now, maxEntries: 100, deadline: Date.now() + 5000 });

  assert.deepEqual(scan.found.map((file) => file.relative), ['velho.tmp']);
  assert.deepEqual(scan.left, { recent: 1, links: 1, shared: 1, names: 0, unreadable: 0 });
});
