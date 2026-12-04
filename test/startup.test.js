import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStartup, executableOf } from '../src/startup.js';

test('mostra só o executável, sem argumentos que podem conter segredos', () => {
  assert.equal(executableOf('"C:\\Program Files\\App\\app.exe" --token abc'), 'C:\\Program Files\\App\\app.exe');
  assert.equal(executableOf('C:\\Tools\\run.exe /silent'), 'C:\\Tools\\run.exe');
  assert.equal(executableOf('%windir%\\system32\\x.exe'), '%windir%\\system32\\x.exe');
  assert.equal(executableOf('rundll32 coisa,Entrada senha'), 'rundll32');
});

test('lista programas de inicialização com origem e estado', async () => {
  const startup = createStartup({
    read: async () => [
      { name: 'Zeta', command: 'C:\\z.exe -k 1', source: 'user', state: 3 },
      { name: 'Alfa', command: 'C:\\a.exe', source: 'machine', state: null },
    ],
  });
  const items = (await startup.list()).items.map(({ name, program, source, enabled }) => ({ name, program, source, enabled }));
  assert.deepEqual(items, [
    { name: 'Alfa', program: 'C:\\a.exe', source: 'Todos os usuários', enabled: true },
    { name: 'Zeta', program: 'C:\\z.exe', source: 'Seu usuário', enabled: false },
  ]);
});

const entries = [
  { name: 'Meu', command: 'C:\\a.exe', source: 'user', state: null, approved: 'Run', key: 'Meu' },
  { name: 'Atalho', command: 'C:\\s\\Atalho.lnk', source: 'user', state: 3, file: true, approved: 'StartupFolder', key: 'Atalho.lnk' },
  { name: 'De todos', command: 'C:\\b.exe', source: 'machine', state: null, approved: 'Run', key: 'De todos' },
];

function switchable() {
  const written = new Map();
  const registry = {
    read: async (values) => values.map((value) => written.get(value.key + '|' + value.name) || { exists: false }),
    write: async (changes) => {
      for (const { key, name, type, data } of changes) written.set(key + '|' + name, { exists: true, type, data });
    },
  };
  const refuse = async () => ({ cancelled: true });
  return { written, startup: createStartup({ read: async () => entries, registry, now: () => 0, elevate: refuse }) };
}

const named = async (startup, name) => (await startup.list()).items.find((item) => item.name === name);

test('desliga e religa um item do próprio usuário como o Gerenciador de Tarefas', async () => {
  const { written, startup } = switchable();
  const { id, canToggle } = await named(startup, 'Meu');
  assert.equal(canToggle, true);

  await startup.toggle({ id, enabled: false });
  const [[place, value]] = [...written];
  assert.equal(place, 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run|Meu');
  const off = Buffer.from(value.data, 'base64');
  assert.deepEqual([off.length, off[0], off.readBigUInt64LE(4)], [12, 3, 116444736000000000n]);

  await startup.toggle({ id, enabled: true });
  assert.deepEqual([...Buffer.from([...written.values()][0].data, 'base64')], [2, ...Array(11).fill(0)]);
});

test('usa o nome do arquivo para itens da pasta Inicializar', async () => {
  const { written, startup } = switchable();
  await startup.toggle({ id: (await named(startup, 'Atalho')).id, enabled: true });
  assert.match([...written.keys()][0], /StartupApproved\\StartupFolder\|Atalho\.lnk$/);
});

test('item de todos os usuários pede administrador e é conferido depois', async () => {
  let state = null;
  const scripts = [];
  const startup = createStartup({
    read: async () => [{ ...entries[2], state }],
    elevate: async (script) => { scripts.push(script); state = 3; return { code: 0 }; },
    registry: { read: async () => { throw new Error('não deve usar'); }, write: async () => { throw new Error('não deve usar'); } },
  });
  const [item] = (await startup.list()).items;
  assert.deepEqual([item.canToggle, item.admin], [true, true]);
  await startup.toggle({ id: item.id, enabled: false });
  assert.equal(scripts.length, 1);
  await assert.rejects(startup.toggle({ id: item.id, enabled: true }), /não confirmou/);
});

test('não muda nada com administrador recusado, item inventado ou sem estado pedido', async () => {
  const { written, startup } = switchable();
  const machine = await named(startup, 'De todos');
  await assert.rejects(startup.toggle({ id: machine.id, enabled: false }), /não foi aceito/);
  await assert.rejects(startup.toggle({ id: 'x', enabled: false }), /não está/);
  await assert.rejects(startup.toggle({ id: (await named(startup, 'Meu')).id, enabled: 'não' }), /inválido/);
  assert.equal(written.size, 0);
});

test('avisa se o Windows não guardar a mudança', async () => {
  const registry = { read: async () => [{ exists: false }], write: async () => {} };
  const startup = createStartup({ read: async () => entries, registry });
  await assert.rejects(startup.toggle({ id: (await named(startup, 'Meu')).id, enabled: false }), /não confirmou/);
});

test('se não der para confirmar, avisa que a mudança pode ter sido feita', async () => {
  const registry = { read: async () => { throw new Error('tempo esgotado'); }, write: async () => {} };
  const startup = createStartup({ read: async () => entries, registry });
  await assert.rejects(startup.toggle({ id: (await named(startup, 'Meu')).id, enabled: false }),
    (error) => error.status === 422 && /pode ter sido feita/.test(error.message));
});

test('lê a inicialização real do Windows sem alterar nada', { skip: process.platform !== 'win32', timeout: 60000 }, async () => {
  const { items } = await createStartup().list();
  assert.ok(Array.isArray(items));
  assert.ok(items.every((item) => typeof item.name === 'string' && typeof item.enabled === 'boolean'));
});
