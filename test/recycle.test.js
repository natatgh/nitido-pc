import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { windowsBin } from '../src/recycle.js';

// Uses the real Windows Recycle Bin, only with files created here; each moved file is restored.
const options = { skip: process.platform !== 'win32', timeout: 90000 };

async function lock(context, path) {
  const script = "$f=[IO.File]::Open($env:NITIDO_LOCK,'Open','Read','None');[Console]::Out.WriteLine('locked');" +
    '[void][Console]::In.ReadLine();$f.Close()';
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, NITIDO_LOCK: path }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const release = async () => {
    if (child.exitCode !== null) return;
    child.stdin.end('\n');
    await once(child, 'exit');
  };
  context.after(release);
  await once(child.stdout, 'data');
  return release;
}

test('envia à Lixeira do Windows, restaura e mantém arquivo em uso', options, async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'nitido-bin-test-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const free = join(root, "recuperação de teste [1] 'a'.tmp");
  const busy = join(root, 'em-uso.tmp');
  await writeFile(free, 'conteudo recuperavel');
  await writeFile(busy, 'ocupado');
  const cleanup = createCleanup({
    rules: [{ id: 'temp', label: 'Teste', root: () => root }],
    bin: windowsBin(),
    now: () => Date.now() + 8 * 24 * 60 * 60 * 1000,
  });
  const plan = await cleanup.preview();
  const release = await lock(context, busy);
  const result = await cleanup.execute({
    planId: plan.planId, itemIds: plan.categories[0].items.map((item) => item.id),
  });
  await release();

  assert.deepEqual(result.moved.map((item) => item.relative), ["recuperação de teste [1] 'a'.tmp"], JSON.stringify(result));
  assert.deepEqual(result.skipped.map((item) => item.relative), ['em-uso.tmp']);
  assert.match(result.skipped[0].reason, /em uso/);
  await assert.rejects(readFile(free));
  assert.equal(await readFile(busy, 'utf8'), 'ocupado');

  await cleanup.restore({ itemId: result.moved[0].id });
  assert.equal(await readFile(free, 'utf8'), 'conteudo recuperavel');
});

test('mantém o arquivo quando ele não cabe no limite da Lixeira', options, async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'nitido-quota-test-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'grande.tmp');
  await writeFile(path, 'conteudo');
  const cleanup = createCleanup({
    rules: [{ id: 'temp', label: 'Teste', root: () => root }],
    bin: windowsBin({ quotaLimit: 1 }),
    now: () => Date.now() + 8 * 24 * 60 * 60 * 1000,
  });
  const plan = await cleanup.preview();
  const result = await cleanup.execute({ planId: plan.planId, itemIds: [plan.categories[0].items[0].id] });
  assert.equal(result.moved.length, 0, JSON.stringify(result));
  assert.match(result.skipped[0].reason, /limite da Lixeira/);
  assert.equal(await readFile(path, 'utf8'), 'conteudo');
});
