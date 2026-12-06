import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { createDiskActivity } from '../src/disk-activity.js';
import { createDiagnostics } from '../src/diagnostics.js';

function fixture(context, options = {}) {
  const children = [];
  let clock = 1000;
  const disk = createDiskActivity({ platform: 'win32', now: () => clock,
    launch: () => {
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.killed = false;
      child.kill = () => { child.killed = true; child.emit('exit', 0); };
      children.push(child);
      return child;
    }, ...options,
  });
  context.after(disk.close);
  return { disk, children, advance: (milliseconds) => { clock += milliseconds; } };
}

test('reutiliza um coletor de disco e recebe amostras divididas entre mensagens', async (context) => {
  const { disk, children } = fixture(context);
  const first = disk.read();
  const second = disk.read();
  assert.equal(children.length, 1);
  children[0].stdout.write('{"percent":');
  children[0].stdout.write('27}\n');
  assert.deepEqual(await Promise.all([first, second]), [27, 27]);
  children[0].stdout.write('{"percent":4}\n');
  assert.equal(await disk.read(), 4);
  assert.equal(children.length, 1);
});

test('não apresenta amostras antigas ou percentuais inválidos como atividade atual', async (context) => {
  const { disk, children, advance } = fixture(context);
  const first = disk.read();
  children[0].stdout.write('{"percent":42}\n');
  assert.equal(await first, 42);
  advance(8000);
  assert.equal(await disk.read(), null);
  children[0].stdout.write('{"percent":200}\n');
  assert.equal(await disk.read(), null);
  children[0].stdout.write('{"percent":null}\n');
  assert.equal(await disk.read(), null);
});

test('uma falha do contador não derruba o diagnóstico nem cria processos em sequência', async (context) => {
  const { disk, children, advance } = fixture(context);
  const first = disk.read();
  children[0].emit('error', new Error('contador indisponível'));
  assert.equal(await first, null);
  assert.equal(await disk.read(), null);
  assert.equal(children.length, 1);
  advance(11000);
  const next = disk.read();
  children[1].stdout.write('{"percent":8}\n');
  assert.equal(await next, 8);
});

test('encerra o coletor quando não há mais consultas e permite retomar', async (context) => {
  const { disk, children } = fixture(context, { idleMilliseconds: 15 });
  const first = disk.read();
  children[0].stdout.write('{"percent":2}\n');
  await first;
  await wait(35);
  assert.equal(children[0].killed, true);
  const resumed = disk.read();
  children[1].stdout.write('{"percent":3}\n');
  assert.equal(await resumed, 3);
});

test('em outro sistema informa atividade indisponível sem tentar iniciar PowerShell', async () => {
  const disk = createDiskActivity({ platform: 'linux', launch: () => assert.fail('não deve iniciar') });
  assert.equal(await disk.read(), null);
});

test('consultas simultâneas compartilham a amostra e mantêm atividade separada do espaço ocupado', async () => {
  let reads = 0;
  let closed = false;
  const diagnostics = createDiagnostics({ disk: { read: async () => { reads += 1; return 12; }, close: () => { closed = true; } } });
  const first = diagnostics();
  assert.equal(first, diagnostics());
  const value = await first;
  assert.equal(reads, 1);
  assert.equal(value.diskActivityPercent, 12);
  assert.ok(value.memoryTotalBytes > 0);
  assert.ok(value.volume.totalBytes > 0);
  diagnostics.close();
  assert.equal(closed, true);
});
