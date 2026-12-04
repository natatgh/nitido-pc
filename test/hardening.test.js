import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCleanup } from '../src/cleanup.js';
import { createDiskMap } from '../src/diskmap.js';
import { windowsBin } from '../src/recycle.js';
import { install } from '../src/setup.js';
import { executableOf } from '../src/startup.js';
import { createTrash, fileStore } from '../src/trash.js';
import { realpath } from 'node:fs/promises';

const windows = { skip: process.platform !== 'win32', timeout: 90000 };

async function folder(context) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'nitido-hardening-')));
  context.after(() => rm(base, { recursive: true, force: true }));
  return base;
}

const entryFor = async (root, path, extra = {}) => {
  const info = await stat(path);
  return { id: 'item', root, path, bytes: info.size, mtimeMs: info.mtimeMs, ...extra };
};

test('a busca de cópias ignora nomes que o Windows confundiria com um vizinho', windows, async (context) => {
  const root = await folder(context);
  await mkdir(join(root, 'pasta.'));
  for (const name of ['a.bin', 'a.bin.', 'b.bin ', join('pasta.', 'c.bin')]) await writeFile(join(root, name), 'igual');
  const map = createDiskMap({
    roots: [{ id: 'area', label: 'Área', path: () => root }], minDuplicateBytes: 1, open: async () => {},
  });
  const top = await map.scan({ rootId: 'area' });
  assert.deepEqual((await map.duplicates({ scanId: top.scanId })).groups, []);
});

test('o Windows não recebe um caminho que ele reescreveria', windows, async (context) => {
  const root = await folder(context);
  await writeFile(join(root, 'a.bin'), 'fica');
  const entry = await entryFor(root, join(root, 'a.bin'));

  const [answer] = await windowsBin().move([{ ...entry, path: entry.path + '.' }]);

  assert.equal(answer.ok, false);
  assert.equal(await readFile(entry.path, 'utf8'), 'fica');
});

test('não move uma cópia quando a que deve ficar não está intacta', windows, async (context) => {
  const root = await folder(context);
  const removal = join(root, 'remover.bin');
  await writeFile(removal, 'igual');
  const keeper = { path: join(root, 'sumiu.bin'), bytes: 5, mtimeMs: 0 };

  const [answer] = await windowsBin().move([await entryFor(root, removal, { keeper })]);

  assert.deepEqual([answer.ok, answer.reason], [false, 'no-twin']);
  assert.equal(await readFile(removal, 'utf8'), 'igual');
});

test('move a cópia segurando a que fica, depois restaura só no local registrado pela Lixeira', windows, async (context) => {
  const root = await folder(context);
  const removal = join(root, 'remover.bin');
  const kept = join(root, 'fica.bin');
  await writeFile(removal, 'igual');
  await writeFile(kept, 'igual');
  const info = await stat(kept);
  const bin = windowsBin();
  const keeper = { path: kept, bytes: info.size, mtimeMs: info.mtimeMs };

  const [moved] = await bin.move([await entryFor(root, removal, { keeper })]);
  assert.equal(moved.ok, true, JSON.stringify(moved));
  const forged = await bin.restore({ binPath: moved.binPath, originalPath: join(root, 'outro.bin'), root });
  assert.equal(forged.ok, false);
  await assert.rejects(stat(removal), { code: 'ENOENT' });
  const restored = await bin.restore({ binPath: moved.binPath, originalPath: removal, root });

  assert.equal(restored.ok, true);
  assert.equal(await readFile(removal, 'utf8'), 'igual');
});

test('um histórico ilegível é preservado antes de começar outro', async (context) => {
  const base = await folder(context);
  const ledger = join(base, 'historico.json');
  await writeFile(ledger, '{quebrado');

  await createTrash({ bin: {}, store: fileStore(ledger) }).record([]);

  const kept = (await readdir(base)).find((name) => name.includes('corrompido'));
  assert.equal(await readFile(join(base, kept), 'utf8'), '{quebrado');
});

test('uma falha de leitura do histórico não o substitui por um vazio', async (context) => {
  const base = await folder(context);
  const ledger = join(base, 'historico.json');
  await mkdir(ledger);

  await assert.rejects(createTrash({ bin: {}, store: fileStore(ledger) }).record([]));
});

test('descarta registros com data inválida ou caminho de rede', async (context) => {
  const base = await folder(context);
  const ledger = join(base, 'historico.json');
  const good = { id: '1', key: 'k', label: 'l', root: base, originalPath: join(base, 'a'),
    binPath: join(base, 'b'), bytes: 1, movedAt: new Date().toISOString() };
  await writeFile(ledger, JSON.stringify([
    good, { ...good, id: '2', movedAt: 'ontem' }, { ...good, id: '3', binPath: '\\\\servidor\\x' },
  ]));

  const { items } = await createTrash({ bin: {}, store: fileStore(ledger) }).list();

  assert.deepEqual(items.map((item) => item.id), ['1']);
});

test('a limpeza informa quando o histórico não pôde ser gravado', async (context) => {
  const root = await folder(context);
  await writeFile(join(root, 'a.tmp'), 'x');
  const trash = createTrash({ bin: {}, store: { load: async () => [], save: async () => { throw new Error('disco'); } } });
  const cleanup = createCleanup({
    rules: [{ id: 'temp', label: 'Teste', root: () => root }], trash,
    bin: { move: async (entries) => entries.map(({ id }) => ({ id, ok: true, binPath: 'x' })) },
    now: () => Date.now() + 8 * 24 * 60 * 60 * 1000,
  });
  const plan = await cleanup.preview();

  const result = await cleanup.execute({ planId: plan.planId, itemIds: [plan.categories[0].items[0].id] });

  assert.equal(result.moved.length, 1);
  assert.equal(result.historySaved, false);
});

test('não mostra argumentos de comandos sem caminho completo', () => {
  assert.equal(executableOf('powershell -Token SEGREDO -File C:\\x.bat'), 'powershell');
  assert.equal(executableOf('C:\\App\\run -k SEGREDO C:\\x.bat'), 'C:\\App\\run');
  const exists = (path) => path === 'C:\\Program Files\\App\\run.exe';
  assert.equal(executableOf('C:\\Program Files\\App\\run.exe /s', exists), 'C:\\Program Files\\App\\run.exe');
  assert.equal(executableOf('C:\\Program Files\\App\\run -k SEGREDO', exists), 'C:\\Program Files\\App\\run.exe');
});

test('nunca mostra o que vem depois do programa quando o arquivo não é encontrado', () => {
  const cases = [
    'C:\\App\\run SEGREDO C:\\data\\x.bat', 'C:\\App\\run password=SEGREDO other.exe',
    '%LOCALAPPDATA%\\App\\launcher SEGREDO helper.exe', 'C:\\App\\run\t-k SEGREDO C:\\x.bat',
    '"C:\\App\\run.exe -token SEGREDO', 'C:\\App\\run.exe/token:SEGREDO',
  ];
  for (const command of cases) assert.doesNotMatch(executableOf(command, () => false), /SEGREDO/, command);
});

test('um pacote incompleto não desmonta a instalação anterior', async (context) => {
  const base = await folder(context);
  const source = join(base, 'pacote');
  const target = join(base, 'destino');
  await mkdir(join(source, 'app'), { recursive: true });
  await mkdir(join(target, 'app'), { recursive: true });
  await writeFile(join(target, '.nitido-instalado'), '');
  await writeFile(join(target, 'app', 'atual.js'), 'funciona');

  await assert.rejects(install({ source, target, shortcutDir: base, createShortcut: async () => {} }), /incompleto/);

  assert.equal(await readFile(join(target, 'app', 'atual.js'), 'utf8'), 'funciona');
});

test('guarda uma cópia do histórico quando precisa descartar registros', async (context) => {
  const base = await folder(context);
  const ledger = join(base, 'historico.json');
  await writeFile(ledger, '[{"id":"ruim"}]');
  const trash = createTrash({ bin: {}, store: fileStore(ledger) });

  await trash.list();
  await trash.list();

  const copies = (await readdir(base)).filter((name) => name.includes('descartados'));
  assert.equal(copies.length, 1);
  assert.equal(await readFile(join(base, copies[0]), 'utf8'), '[{"id":"ruim"}]');
});

test('restaurar continua valendo quando o histórico não pode ser atualizado', async (context) => {
  const root = await folder(context);
  const record = { id: '1', key: 'k', label: 'l', root, originalPath: join(root, 'a'),
    binPath: join(root, 'b'), bytes: 1, movedAt: new Date().toISOString() };
  const trash = createTrash({
    bin: { restore: async () => ({ ok: true }) },
    store: { load: async () => [record], save: async () => { throw new Error('disco'); } },
  });
  trash.register('k', { root: () => root });

  assert.deepEqual(await trash.restore({ itemId: '1' }), { restored: true, name: 'a', historySaved: false });
});

test('o Windows recusa um histórico que só difere por forma Unicode', windows, async (context) => {
  const root = await folder(context);
  const path = join(root, 'caf\u00e9.bin');
  await writeFile(path, 'x');
  const bin = windowsBin();
  const [moved] = await bin.move([await entryFor(root, path)]);
  assert.equal(moved.ok, true, JSON.stringify(moved));

  const forged = await bin.restore({ binPath: moved.binPath, originalPath: join(root, 'cafe\u0301.bin'), root });

  assert.equal(forged.ok, false);
  assert.equal((await bin.restore({ binPath: moved.binPath, originalPath: path, root })).ok, true);
});

test('o desinstalador não deixa o nome da pasta do usuário virar comando', async () => {
  const script = await readFile(new URL('../installer/Desinstalar.cmd', import.meta.url), 'utf8');
  for (const line of script.split(/\r?\n/).filter((text) => /^\s*echo /i.test(text))) {
    assert.doesNotMatch(line, /(?<!%)%[A-Z]+%(?!%)/i, line);
  }
});

test('recusa instalar quando pacote e destino estão um dentro do outro', async (context) => {
  const base = await folder(context);
  const target = join(base, 'destino');
  const source = join(target, 'app', 'pacote');
  await mkdir(source, { recursive: true });
  await writeFile(join(target, '.nitido-instalado'), '');

  await assert.rejects(install({ source, target, shortcutDir: base, createShortcut: async () => {} }), /pacote extraído/);

  assert.ok(await stat(source));
});

test('os arquivos .cmd não usam redirecionamento de outro sistema', async () => {
  const installer = new URL('../installer/', import.meta.url);
  for (const name of (await readdir(installer)).filter((file) => file.endsWith('.cmd'))) {
    assert.doesNotMatch(await readFile(new URL(name, installer), 'utf8'), /\/dev\//, name);
  }
});
