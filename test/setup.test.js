import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { install, marker, registerApp, removeWindowData, unregisterApp } from '../src/setup.js';

async function fixture(context) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-setup-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const source = join(base, 'pacote');
  await mkdir(join(source, 'runtime'), { recursive: true });
  await mkdir(join(source, 'app'), { recursive: true });
  await writeFile(join(source, 'runtime', 'node.exe'), 'runtime');
  await writeFile(join(source, 'app', 'versao.txt'), 'um');
  await writeFile(join(source, 'app', 'Desinstalar.cmd'), 'desinstalar');
  await writeFile(join(source, 'Abrir Nitido PC.cmd'), 'abrir');
  await writeFile(join(source, 'LEIA-ME.txt'), 'leia');
  await writeFile(join(source, 'LICENSE.txt'), 'licenca');
  await writeFile(join(source, 'NitidoPC.exe'), 'programa');
  for (const name of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll']) {
    await writeFile(join(source, name), 'biblioteca');
  }
  return { base, source, target: join(base, 'destino'), shortcutDir: join(base, 'atalhos') };
}

const read = (...parts) => readFile(join(...parts), 'utf8');

test('instala no destino indicado e cria o atalho', async (context) => {
  const options = await fixture(context);
  const shortcuts = [];

  await install({ ...options, createShortcut: async (shortcut) => shortcuts.push(shortcut) });

  assert.equal(await read(options.target, 'app', 'versao.txt'), 'um');
  assert.equal(await read(options.target, 'Desinstalar.cmd'), 'desinstalar');
  assert.equal(await read(options.target, 'LICENSE.txt'), 'licenca');
  assert.ok(await stat(join(options.target, marker)));
  assert.deepEqual(shortcuts, [{
    path: join(options.shortcutDir, 'Nitido PC.lnk'),
    target: join(options.target, 'NitidoPC.exe'),
    folder: options.target,
  }]);
});

test('atualiza uma instalação anterior sem manter arquivos antigos do programa', async (context) => {
  const options = await fixture(context);
  const createShortcut = async () => {};
  await install({ ...options, createShortcut });
  await writeFile(join(options.target, 'app', 'antigo.js'), 'velho');
  await writeFile(join(options.source, 'app', 'versao.txt'), 'dois');

  await install({ ...options, createShortcut });

  assert.equal(await read(options.target, 'app', 'versao.txt'), 'dois');
  await assert.rejects(stat(join(options.target, 'app', 'antigo.js')), { code: 'ENOENT' });
});

test('anota a versão substituída, e reinstalar a mesma não apaga a anotação', async (context) => {
  const options = await fixture(context);
  const createShortcut = async () => {};
  const manifest = (version) => writeFile(join(options.source, 'app', 'package.json'), JSON.stringify({ version }));
  const replaced = () => read(options.target, 'app', 'anterior.json');
  await manifest('1.0.0');
  await install({ ...options, createShortcut });
  await assert.rejects(replaced(), { code: 'ENOENT' });

  await manifest('1.1.0');
  await install({ ...options, createShortcut });
  await install({ ...options, createShortcut });

  assert.deepEqual(JSON.parse(await replaced()), { version: '1.0.0' });
});

test('fecha o app aberto antes de atualizar e não mexe se ele continuar aberto', async (context) => {
  const options = await fixture(context);
  const createShortcut = async () => {};
  const asked = [];
  const close = async (target) => { asked.push(target); return false; };
  await install({ ...options, createShortcut, close });
  await writeFile(join(options.source, 'app', 'versao.txt'), 'dois');

  await assert.rejects(install({ ...options, createShortcut, close }), /Feche o Nítido PC/);

  // The first install had nothing to close.
  assert.deepEqual(asked, [options.target]);
  assert.equal(await read(options.target, 'app', 'versao.txt'), 'um');
});

test('remove só o que a janela do programa guardou', async (context) => {
  const { base } = await fixture(context);
  const alone = join(base, 'janela');
  const shared = join(base, 'com outro arquivo');
  for (const folder of [alone, shared]) await mkdir(join(folder, 'EBWebView'), { recursive: true });
  await writeFile(join(shared, 'historico.json'), '{}');

  await removeWindowData(alone);
  await removeWindowData(shared);
  await removeWindowData(join(base, 'nunca existiu'));

  await assert.rejects(stat(alone), { code: 'ENOENT' });
  await assert.rejects(stat(join(shared, 'EBWebView')), { code: 'ENOENT' });
  assert.equal(await read(shared, 'historico.json'), '{}');
});

test('entra e sai da lista de aplicativos em uma chave de teste', { skip: process.platform !== 'win32' }, async (context) => {
  const options = await fixture(context);
  await writeFile(join(options.source, 'app', 'package.json'), '{"version":"9.9.9"}');
  await install({ ...options, createShortcut: async () => {} });
  const base = 'HKCU\\Software\\NitidoPC-Teste-apps-' + process.pid;
  const key = base.replace('HKCU', 'HKCU:') + '\\NitidoPC';
  const query = () => spawnSync('reg', ['query', base + '\\NitidoPC'], { encoding: 'utf8' });
  context.after(() => spawnSync('reg', ['delete', base, '/f']));

  await registerApp({ target: options.target, key });
  const written = query();
  // Another install must not remove this entry.
  await unregisterApp({ target: join(options.base, 'outra'), key });
  const kept = query().status;
  await unregisterApp({ target: options.target, key });

  assert.match(written.stdout, /DisplayVersion\s+REG_SZ\s+9\.9\.9/);
  assert.match(written.stdout, /\/desinstalar/);
  assert.equal(kept, 0);
  assert.notEqual(query().status, 0);
});

test('recusa uma pasta ocupada que não é uma instalação', async (context) => {
  const options = await fixture(context);
  await mkdir(join(options.target, 'app'), { recursive: true });
  await writeFile(join(options.target, 'app', 'meu-arquivo.txt'), 'importante');

  await assert.rejects(install({ ...options, createShortcut: async () => {} }), /já contém outros arquivos/);

  assert.equal(await read(options.target, 'app', 'meu-arquivo.txt'), 'importante');
});

test('cria um atalho real do Windows em uma pasta isolada', { skip: process.platform !== 'win32' }, async (context) => {
  const options = await fixture(context);

  await install(options);

  assert.ok((await stat(join(options.shortcutDir, 'Nitido PC.lnk'))).size > 0);
});
