import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { elevator } from '../src/elevated.js';
import { createMaintenance } from '../src/maintenance.js';
import { machineFlagScript } from '../src/startup.js';

// Nothing here asks for administrator rights or runs the real maintenance tools.
function setup(answer = { code: 0 }) {
  const scripts = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const tools = createMaintenance({
    elevate: async (script) => { scripts.push(script); await held; return answer; },
    flush: async () => ({ code: 0 }),
  });
  return { tools, scripts, release };
}

const item = async (tools, id) => (await tools.list()).items.find((candidate) => candidate.id === id);

test('só o que pede administrador passa pela elevação, uma tarefa por vez', async () => {
  const { tools, scripts, release } = setup();
  await tools.start({ id: 'repair' });
  assert.equal((await item(tools, 'repair')).state, 'running');
  await assert.rejects(tools.start({ id: 'dns' }), /andamento/);
  release();
  await tools.settled();
  assert.equal((await item(tools, 'repair')).state, 'done');
  assert.match(scripts[0], /RestoreHealth[\s\S]*scannow/);

  await tools.start({ id: 'dns' });
  await tools.settled();
  assert.equal((await item(tools, 'dns')).state, 'done');
  assert.equal(scripts.length, 1);
});

test('diz quando o administrador é recusado, quando falha e quando não há resposta', async () => {
  for (const [answer, state, words] of [
    [{ cancelled: true }, 'cancelled', /Nada foi feito/],
    [{ code: 10 }, 'failed', /DISM/],
    [{ code: 3010 }, 'done', /Reinicie/],
    [{ unknown: true }, 'failed', /ainda estar em andamento/],
  ]) {
    const { tools, release } = setup(answer);
    release();
    await tools.start({ id: 'repair' });
    await tools.settled();
    const done = await item(tools, 'repair');
    assert.equal(done.state, state);
    assert.match(done.message, words);
  }
});

test('recusa tarefa inventada', async () => {
  await assert.rejects(setup().tools.start({ id: 'formatar' }), /indisponível/);
});

test('a elevação envia o script codificado e entende a resposta', async () => {
  const sent = [];
  const elevate = elevator(async (launcher, input) => { sent.push([launcher, input]); return [{ code: 3 }]; });
  assert.deepEqual(await elevate('exit 3'), { code: 3 });
  assert.match(sent[0][0], /-Verb RunAs/);
  assert.equal(Buffer.from(sent[0][1].command, 'base64').toString('utf16le'), 'exit 3');
  assert.deepEqual(await elevator(async () => [])('x'), { unknown: true });
});

test('o script da chave de todos os usuários grava o nome como texto, mesmo com aspas', { skip: process.platform !== 'win32', timeout: 60000 }, (context) => {
  const key = 'HKEY_CURRENT_USER\\Software\\NitidoPC-Teste-' + randomUUID();
  context.after(() => {
    try { execFileSync('reg', ['delete', key, '/f'], { stdio: 'ignore' }); } catch { /* already gone */ }
  });
  const name = "it's $(calc) \"x\" ação";
  // Run without elevation against a test key.
  const script = machineFlagScript({ key, name, data: Buffer.from([3, 0, 255]).toString('base64') });
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: 'ignore' });
  const read = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "[Convert]::ToBase64String([Microsoft.Win32.Registry]::GetValue($env:NITIDO_KEY, $env:NITIDO_NAME, $null))"],
  { env: { ...process.env, NITIDO_KEY: key, NITIDO_NAME: name } });
  assert.equal(read.toString().trim(), 'AwD/');
});
