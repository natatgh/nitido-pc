import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUpdates } from '../src/updates.js';
import { parseUpgrades } from '../src/winget.js';

// Nothing here runs winget: its table is reproduced as printed by Windows in Portuguese.
const row = (name, id, current, available) => name.padEnd(30) + id.padEnd(26) + current.padEnd(12) + available.padEnd(12) + 'winget';
const table = [
  '\r   - \r   \\ \r' + row('Nome', 'ID', 'Versão', 'Disponível').replace(/winget$/, 'Origem'),
  '-'.repeat(86),
  row('7-Zip 26.05 (x64)', '7zip.7zip', '26.05', '26.06'),
  row('Cursor (User)', 'Anysphere.Cursor', '< 3.29.9', '3.32.25'),
  row('Nome muito grande cortado pel…', 'Cortado.Id…', '1.0', '2.0'),
  '2 atualizações disponíveis.',
  '',
  row('Nome', 'ID', 'Versão', 'Disponível'),
  '-'.repeat(86),
].join('\r\n');

test('lê a tabela do winget e deixa de fora o que veio cortado', () => {
  assert.deepEqual(parseUpgrades(table), [
    { name: '7-Zip 26.05 (x64)', id: '7zip.7zip', current: '26.05', available: '26.06' },
    { name: 'Cursor (User)', id: 'Anysphere.Cursor', current: '< 3.29.9', available: '3.32.25' },
  ]);
  assert.deepEqual(parseUpgrades('Nenhum pacote instalado encontrado.'), []);
});

function setup(codes = {}) {
  const calls = [];
  const updates = createUpdates({
    winget: async (args) => {
      calls.push(args);
      return args.includes('--id') ? { code: codes[args[2]] ?? 0, output: '' } : { code: 0, output: table };
    },
  });
  return { updates, calls };
}

test('atualiza um por vez só o que a busca listou', async () => {
  const { updates, calls } = setup({ 'Anysphere.Cursor': -1978335189 });
  await assert.rejects(updates.update({ ids: ['7zip.7zip'] }), /de novo/);
  assert.equal((await updates.check()).items.length, 2);
  for (const ids of [[], ['Outro.Programa'], ['7zip.7zip', '7zip.7zip'], 'x']) {
    await assert.rejects(updates.update({ ids }), /de novo/);
  }

  await updates.update({ ids: ['7zip.7zip', 'Anysphere.Cursor'] });
  await assert.rejects(updates.check(), /andamento/);
  await updates.settled();

  const states = (await updates.list()).items.map((item) => item.state);
  assert.deepEqual(states, ['done', 'failed']);
  assert.match((await updates.list()).items[1].message, /8a15002b/);
  assert.deepEqual(calls.slice(1).map((args) => args.slice(0, 4)), [
    ['upgrade', '--id', '7zip.7zip', '--exact'], ['upgrade', '--id', 'Anysphere.Cursor', '--exact'],
  ]);
  assert.ok(calls.every((args) => !args.includes('--accept-source-agreements')));
});

test('avisa quando o winget não responde', async () => {
  const updates = createUpdates({ winget: async () => ({ code: null, output: '' }) });
  await assert.rejects(updates.check(), /winget/);
});
