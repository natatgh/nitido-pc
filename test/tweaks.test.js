import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRegistry } from '../src/registry.js';
import { createTweaks, jsonStore, memoryBackups, tweakDefinitions } from '../src/tweaks.js';

const id = (value) => (value.key + '\\' + value.name).toLowerCase();

function memoryRegistry(initial = []) {
  const values = new Map(initial.map((value) => [id(value), { type: value.type, data: value.data }]));
  const registry = {
    values,
    async read(wanted) {
      return wanted.map((value) => (values.has(id(value)) ? { exists: true, ...values.get(id(value)) } : { exists: false }));
    },
    async write(changes) {
      for (const change of changes) {
        if (change.remove) values.delete(id(change));
        else values.set(id(change), { type: change.type, data: change.data });
      }
    },
  };
  return registry;
}

const sample = [{
  id: 'teste', label: 'Teste', purpose: 'p', expect: 'e', caution: 'c', applies: 'a',
  values: [
    { key: 'Control Panel\\Mouse', name: 'A', type: 'String', data: '0' },
    { key: 'Software\\X', name: 'B', type: 'DWord', data: 0 },
  ],
}];
const original = [{ key: 'Control Panel\\Mouse', name: 'A', type: 'String', data: '7' }];

function setup(options = {}) {
  const registry = memoryRegistry(options.initial || original);
  const store = options.store || memoryBackups();
  return { registry, store, tweaks: createTweaks({ registry, store, definitions: sample }) };
}

const state = async (tweaks) => (await tweaks.list()).items[0];

test('aplica guardando o valor anterior e desfaz exatamente', async () => {
  const { registry, tweaks } = setup();
  assert.deepEqual([(await state(tweaks)).state, (await state(tweaks)).canUndo], ['off', false]);

  await tweaks.apply({ id: 'teste' });
  assert.deepEqual([(await state(tweaks)).state, (await state(tweaks)).canUndo], ['on', true]);

  const result = await tweaks.undo({ id: 'teste' });
  assert.equal(result.kept, 0);
  assert.deepEqual([...registry.values], [['control panel\\mouse\\a', { type: 'String', data: '7' }]]);
  assert.equal((await state(tweaks)).canUndo, false);
});

test('não muda nada se não conseguir guardar o valor anterior', async () => {
  const store = { load: async () => ({}), save: async () => { throw new Error('disco cheio'); } };
  const { registry, tweaks } = setup({ store });
  await assert.rejects(tweaks.apply({ id: 'teste' }), /guardar/);
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
});

test('desfazer não passa por cima de uma mudança feita fora do app', async () => {
  const { registry, tweaks } = setup();
  await tweaks.apply({ id: 'teste' });
  await registry.write([{ ...sample[0].values[0], data: '3' }]);

  const result = await tweaks.undo({ id: 'teste' });

  assert.equal(result.kept, 1);
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '3');
  assert.equal(registry.values.has('software\\x\\b'), false);
});

test('o valor que não voltou é informado e continua arquivado', async () => {
  const { registry, store, tweaks } = setup();
  await tweaks.apply({ id: 'teste' });
  await registry.write([{ ...sample[0].values[0], data: '3' }]);

  const result = await tweaks.undo({ id: 'teste' });

  assert.deepEqual(result.originals, ['HKCU\\Control Panel\\Mouse › A: 7']);
  assert.equal((await store.load()).anteriores[0].values[0].previous.data, '7');
});

test('explica o que aconteceu quando o arquivo não pode ser atualizado depois da mudança', async () => {
  const backups = memoryBackups();
  let broken = false;
  const store = { load: backups.load, save: async (next) => { if (broken) throw new Error('EPERM'); return backups.save(next); } };
  const { registry, tweaks } = setup({ store });
  await tweaks.apply({ id: 'teste' });
  broken = true;
  await assert.rejects(tweaks.undo({ id: 'teste' }), (error) => error.status === 422 && /voltaram/.test(error.message));
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
});

test('aplicar de novo mantém o primeiro valor guardado', async () => {
  const { registry, tweaks } = setup();
  await tweaks.apply({ id: 'teste' });
  await registry.write([{ ...sample[0].values[1], data: 5 }]);
  await tweaks.apply({ id: 'teste' });
  await tweaks.undo({ id: 'teste' });
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
  assert.equal(registry.values.get('software\\x\\b').data, 5);
});

test('recoloca os valores se o Windows não aceitar a mudança', async () => {
  const { registry, tweaks } = setup();
  const write = registry.write;
  let first = true;
  registry.write = async (changes) => {
    if (!first) return write(changes);
    first = false;
    await write(changes.slice(0, 1));
    throw new Error('negado');
  };
  await assert.rejects(tweaks.apply({ id: 'teste' }), /recolocados/);
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
  assert.equal((await state(tweaks)).canUndo, false);
});

test('recusa ajuste inventado, repetido ou sem valor guardado', async () => {
  const { tweaks } = setup();
  await assert.rejects(tweaks.apply({ id: 'outro' }), /Ajuste/);
  await assert.rejects(tweaks.undo({ id: 'teste' }), /guardado/);
  await tweaks.apply({ id: 'teste' });
  await assert.rejects(tweaks.apply({ id: 'teste' }), /já está/);
});

test('registro guardado e adulterado não escreve nada', async () => {
  for (const previous of [{ exists: true, type: 'Outro', data: '1' }, { exists: true, type: 'DWord', data: 'x' }, null]) {
    const store = memoryBackups({ teste: { values: sample[0].values.map(({ key, name }) => ({ key, name, previous })) } });
    const { registry, tweaks } = setup({ store });
    await assert.rejects(tweaks.undo({ id: 'teste' }), /ilegível/);
    assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
  }
});

test('arquivo de valores guardados corrompido é preservado e bloqueia mudanças', async (context) => {
  const folder = await mkdtemp(join(tmpdir(), 'nitido-ajustes-'));
  context.after(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, 'ajustes.json');
  await writeFile(path, '{quebrado');
  const { registry, tweaks } = setup({ store: jsonStore(path) });
  await assert.rejects(tweaks.apply({ id: 'teste' }), /ilegível/);
  assert.match((await tweaks.list()).warning, /ilegível/);
  assert.equal(await readFile(path, 'utf8'), '{quebrado');
  assert.equal(registry.values.get('control panel\\mouse\\a').data, '7');
});

test('os ajustes oferecidos só mexem no usuário atual e explicam o cuidado', () => {
  assert.deepEqual(tweakDefinitions.map((tweak) => tweak.id), ['mouse', 'keyboard', 'transparency', 'animations']);
  for (const tweak of tweakDefinitions) {
    for (const field of ['label', 'purpose', 'expect', 'caution', 'applies']) assert.ok(tweak[field], tweak.id + ' ' + field);
    for (const value of tweak.values) assert.match(value.key, /^(Control Panel|Software)\\/);
  }
});

test('o Windows guarda e devolve cada tipo de valor em uma chave de teste isolada', { skip: process.platform !== 'win32', timeout: 90000 }, async (context) => {
  const prefix = 'Software\\NitidoPC-Teste-' + randomUUID();
  context.after(() => {
    try { execFileSync('reg', ['delete', 'HKCU\\' + prefix, '/f'], { stdio: 'ignore' }); } catch { /* already gone */ }
  });
  const registry = createRegistry({ prefix });
  const values = [
    { key: 'Control Panel\\Mouse', name: 'texto', type: 'String', data: 'ação' },
    { key: 'Control Panel\\Mouse', name: 'expansivel', type: 'ExpandString', data: '%TEMP%\\x' },
    { key: 'Software\\A', name: 'numero', type: 'DWord', data: -1 },
    { key: 'Software\\A', name: 'grande', type: 'QWord', data: '9007199254740993' },
    { key: 'Software\\A', name: 'bytes', type: 'Binary', data: Buffer.from([3, 0, 255]).toString('base64') },
    { key: 'Software\\A', name: 'lista', type: 'MultiString', data: ['um'] },
  ];
  assert.deepEqual(await registry.read(values), values.map(() => ({ exists: false })));

  await registry.write(values);
  assert.deepEqual(await registry.read(values), values.map(({ type, data }) => ({ exists: true, type, data })));

  await registry.write(values.map(({ key, name }) => ({ key, name, remove: true })));
  assert.deepEqual(await registry.read(values), values.map(() => ({ exists: false })));

  await assert.rejects(registry.write([{ key: 'SYSTEM\\Outra', name: 'x', type: 'String', data: '1' }]), /registro/);

  const tweaks = createTweaks({ registry, store: memoryBackups() });
  await tweaks.apply({ id: 'mouse' });
  assert.equal((await tweaks.list()).items[0].state, 'on');
  await tweaks.undo({ id: 'mouse' });
  assert.equal((await tweaks.list()).items[0].state, 'off');
});
