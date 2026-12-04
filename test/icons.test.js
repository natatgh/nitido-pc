import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { iconPaths, matchInstalled, readIcons, readStoreApps, storeIcons, withShortcut } from '../src/icons.js';
import { createUpdates } from '../src/updates.js';

test('só abre arquivos locais para desenhar o ícone', () => {
  const env = { ProgramFiles: 'C:\\Program Files' };
  const command = { file: 'C:\\Apps\\unins.exe' };
  assert.deepEqual(iconPaths({ icon: '"%ProgramFiles%\\Jogo\\jogo.exe",0' }, { env, command }),
    ['C:\\Program Files\\Jogo\\jogo.exe', 'C:\\Apps\\unins.exe']);
  assert.deepEqual(iconPaths({ icon: '\\\\servidor\\x\\a.ico' }, { env }), []);
  assert.deepEqual(iconPaths({ icon: 'C:\\x\\nota.txt' }, { env, command: { file: 'C:\\Windows\\System32\\msiexec.exe' } }), []);
});

test('casa o nome do winget com o programa instalado', () => {
  const entries = [{ name: '7-Zip 26.05 (x64)' }, { name: 'Cursor (User)' }, { name: 'Git' }, { name: 'GitHub Desktop' }];
  assert.equal(matchInstalled('7-Zip 26.05 (x64)', '7zip.7zip', entries).name, '7-Zip 26.05 (x64)');
  assert.equal(matchInstalled('Cursor', 'Anysphere.Cursor', entries).name, 'Cursor (User)');
  assert.equal(matchInstalled('Git', 'Git.Git', entries).name, 'Git');
  assert.equal(matchInstalled('Outra Coisa', 'Quem.Sabe', entries), null);
});

test('sem ícone registrado, usa o atalho do menu Iniciar com o mesmo nome', () => {
  const links = [{ name: 'Tailscale', target: 'C:\\Apps\\tailscale-ipn.exe' }, { name: 'Uninstall Jogo', target: 'C:\\Apps\\x.exe' }];
  assert.deepEqual(withShortcut([], 'Tailscale', links), ['C:\\Apps\\tailscale-ipn.exe']);
  assert.deepEqual(withShortcut([], 'Jogo', links), []);
});

test('devolve só imagens válidas, como dado embutido', async () => {
  const found = await readIcons([{ id: 'a', paths: ['C:\\t\\a.exe'] }, { id: 'b', paths: ['C:\\t\\b.exe'] }, { id: 'c', paths: [] }],
    async () => [{ id: 'a', png: 'iVBORw0KGgo=' }, { id: 'b', png: 'javascript:alert(1)' }]);
  assert.deepEqual(found, { a: 'data:image/png;base64,iVBORw0KGgo=' });
});

test('lê o ícone de um programa do próprio Windows', { skip: process.platform !== 'win32' }, async () => {
  const path = join(process.env.SystemRoot, 'System32', 'cmd.exe');
  const found = await readIcons([{ id: 'cmd', paths: [path] }]);
  assert.match(found.cmd, /^data:image\/png;base64,iVBOR/);
});

test('apps da Microsoft Store ganham o ícone pelo nome', () => {
  const apps = [{ name: 'ChatGPT', png: 'AAAA' }, { name: 'WSL', png: 'BBBB' }, { name: 'Ruim', png: '<svg>' }];
  assert.deepEqual(storeIcons([{ id: 'OpenAI.ChatGPT', name: 'ChatGPT' }, { id: 'Microsoft.WSL', name: 'Subsistema do Windows para Linux' },
    { id: 'x.Ruim', name: 'Ruim' }], apps), { 'OpenAI.ChatGPT': 'data:image/png;base64,AAAA', 'Microsoft.WSL': 'data:image/png;base64,BBBB' });
});

test('lê os logotipos dos apps da Store deste Windows', { skip: process.platform !== 'win32' }, async () => {
  for (const app of await readStoreApps()) {
    assert.ok(app.name);
    assert.match(app.png, /^iVBOR/);
  }
});

test('não procura ícones antes de haver lista', async () => {
  const updates = createUpdates({ installed: async () => { throw new Error('não devia'); } });
  assert.deepEqual(await updates.icons(), { icons: {} });
});
