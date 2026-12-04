import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { launchUninstaller, readInstalled } from '../src/installed.js';
import { createPrograms, uninstallerOf } from '../src/programs.js';

const windows = { skip: process.platform !== 'win32' };
const env = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };
const code = '{12345678-1234-1234-1234-123456789ABC}';
const exists = (path) => ['C:\\Program Files\\Jogo Bom\\unins.exe', 'C:\\Users\\x\\AppData\\Local\\App\\Update.exe',
  'C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe'].includes(path);

test('só aceita como desinstalador um programa local que existe', () => {
  const of = (entry) => uninstallerOf({ id: 'x', ...entry }, { exists, env });
  assert.deepEqual(of({ command: 'C:\\Program Files\\Jogo Bom\\unins.exe /SILENT' }),
    { file: 'C:\\Program Files\\Jogo Bom\\unins.exe', args: '/SILENT' });
  assert.deepEqual(of({ command: '"%LOCALAPPDATA%\\App\\Update.exe" --uninstall -s' }),
    { file: 'C:\\Users\\x\\AppData\\Local\\App\\Update.exe', args: '--uninstall -s' });
  assert.deepEqual(of({ command: 'winget uninstall --product-code Gyan.FFmpeg_x' }),
    { file: env.LOCALAPPDATA + '\\Microsoft\\WindowsApps\\winget.exe', args: 'uninstall --product-code Gyan.FFmpeg_x' });
  assert.equal(of({ command: 'winget uninstall --product-code x & calc' }), null);
  const msi = { file: 'C:\\Windows\\System32\\msiexec.exe', args: '/X' + code };
  assert.deepEqual(of({ command: 'MsiExec.exe /I' + code }), msi);
  assert.deepEqual(of({ id: code, installer: '1', command: '' }), msi);
  for (const command of ['', 'rundll32.exe dfshim.dll,ShArpMaintain', '\\\\servidor\\x\\unins.exe', 'C:\\sumiu\\unins.exe', 'cmd /c del C:\\x']) {
    assert.equal(of({ command }), null, command);
  }
});

const entry = (name, extra = {}) => ({
  key: 'CurrentUser\\U\\' + name, id: name, name, command: 'C:\\Program Files\\Jogo Bom\\unins.exe', sizeKb: '1024', ...extra,
});

test('desinstala um por vez e confere na lista se saiu', async () => {
  let entries = [entry('Jogo Bom'), entry('Microsoft Visual C++ Redistributable', { sizeKb: '2048' }),
    entry('Peça do sistema', { system: '1' }), entry('Correção', { release: 'Security Update' }), entry('Sem comando', { command: '' })];
  const launched = [];
  let release;
  const programs = createPrograms({
    exists,
    read: async () => entries,
    launch: async (command) => {
      launched.push(command);
      await new Promise((resolve) => { release = resolve; });
      return { code: 0 };
    },
  });
  await assert.rejects(programs.uninstall({ id: 'x' }), /lista/);
  const { items } = await programs.list();
  assert.deepEqual(items.map((item) => [item.name, item.removable, item.shared]), [
    ['Microsoft Visual C++ Redistributable', true, true], ['Jogo Bom', true, false], ['Sem comando', false, false]]);
  assert.ok(items.every((item) => !('command' in item)));
  await assert.rejects(programs.uninstall({ id: items[2].id }), /lista/);

  await programs.uninstall({ id: items[1].id });
  await assert.rejects(programs.uninstall({ id: items[0].id }), /Termine/);
  while (!release) await wait(5);
  entries = entries.filter((one) => one.name !== 'Jogo Bom');
  release();
  await programs.settled();
  assert.equal((await programs.list()).job.state, 'done');

  release = null;
  await programs.uninstall({ id: items[0].id });
  while (!release) await wait(5);
  release();
  await programs.settled();
  assert.match((await programs.list()).job.message, /continua instalado/);
  assert.equal(launched.length, 2);
});

test('lê a lista do registro em uma chave de teste', windows, async (t) => {
  const path = 'Software\\NitidoPC-Teste-' + process.pid + '\\Uninstall';
  const base = 'HKCU\\Software\\NitidoPC-Teste-' + process.pid;
  t.after(() => execFileSync('reg', ['delete', base, '/f'], { stdio: 'ignore' }));
  const add = (...extra) => execFileSync('reg', ['add', 'HKCU\\' + path + '\\Ficticio', ...extra, '/f'], { stdio: 'ignore' });
  add('/v', 'DisplayName', '/d', 'Programa Fictício');
  add('/v', 'UninstallString', '/d', 'C:\\nada\\unins.exe');
  add('/v', 'EstimatedSize', '/t', 'REG_DWORD', '/d', '10');
  const found = await readInstalled([{ hive: 'CurrentUser', path }]);
  assert.deepEqual(found.map((one) => [one.id, one.name, one.sizeKb, one.command]),
    [['Ficticio', 'Programa Fictício', '10', 'C:\\nada\\unins.exe']]);
});

test('abre o programa indicado, com os argumentos, e espera terminar', windows, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'nitido desinstala '));
  t.after(() => rm(folder, { recursive: true, force: true }));
  // A harmless stand-in for an uninstaller: the command prompt writing into the test folder.
  const marker = join(folder, 'rodou.txt');
  const file = join(process.env.SystemRoot, 'System32', 'cmd.exe');
  assert.deepEqual(await launchUninstaller({ file, args: '/c echo ok> "' + marker + '"' }, { timeout: 30000 }), { code: 0 });
  assert.match(await readFile(marker, 'utf8'), /ok/);
  assert.deepEqual(await launchUninstaller({ file: join(folder, 'nao-existe.exe'), args: '' }, { timeout: 30000 }), { refused: true });
});

test('o painel não se oferece para desinstalar', async () => {
  const entry = (id) => ({ key: 'CurrentUser/' + id, id, name: id, command: '"C:\\Pasta\\' + id + '.exe" /desinstalar' });
  const programs = createPrograms({ read: async () => [entry('NitidoPC'), entry('Outro')], exists: () => true });

  const { items } = await programs.list();

  assert.deepEqual(items.map((item) => item.name), ['Outro']);
});
