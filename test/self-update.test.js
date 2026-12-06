import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSelfUpdater } from '../src/self-update.js';
import { applyUpdate } from '../src/update-runner.mjs';
import { createReleases } from '../src/releases.js';

const version = '0.5.0-beta.9';
const name = 'NitidoPC-Setup-' + version + '-x64.exe';
const url = 'https://github.com/natatgh/nitido-pc/releases/download/v' + version + '/' + name;
const content = Buffer.from('MZ instalador de teste');
const digest = createHash('sha256').update(content).digest('hex');
const metadata = () => ({ assets: [
  { name, size: content.length, digest: 'sha256:' + digest, state: 'uploaded', browser_download_url: url },
  { name: name + '.sha256', state: 'uploaded', browser_download_url: url + '.sha256' },
] });

async function fixture(context, options = {}) {
  const base = await mkdtemp(join(tmpdir(), 'nitido-auto-update-'));
  context.after(() => rm(base, { recursive: true, force: true }));
  const target = join(base, 'instalado');
  await mkdir(join(target, 'runtime'), { recursive: true });
  for (const file of ['.nitido-instalado', 'NitidoPC.exe', 'runtime/node.exe']) await writeFile(join(target, file), 'fixture');
  const launched = [];
  const fetched = [];
  const updater = createSelfUpdater({
    target, temp: base, platform: 'win32', arch: 'x64', isRehearsing: () => false,
    fetcher: async (address, request) => {
      fetched.push([address, request.redirect]);
      return new Response(address.endsWith('.sha256') ? digest + '  ' + name + '\n' : content);
    },
    launch: async (config) => { launched.push(config); },
    ...options,
  });
  return { updater, target, base, launched, fetched };
}

test('baixa só o instalador da versão e arquitetura corretas e confere os dois hashes', async (context) => {
  const { updater, fetched, launched, target } = await fixture(context);
  assert.equal(await updater.available(), true);
  assert.deepEqual(await updater.install(metadata(), version), { started: true, version });
  assert.deepEqual(fetched, [[url + '.sha256', 'manual'], [url, 'manual']]);
  assert.equal(launched.length, 1);
  assert.equal(launched[0].target, target);
  assert.equal(launched[0].digest, digest);
  assert.deepEqual(await readFile(launched[0].setup), content);
  await assert.rejects(updater.install(metadata(), version), /já está/);
});

test('não executa download adulterado ou incompleto e não deixa pacote pronto para instalar', async (context) => {
  const { updater, launched, base } = await fixture(context, {
    fetcher: async (address) => new Response(address.endsWith('.sha256') ? digest + '  ' + name : 'arquivo adulterado'),
  });
  await assert.rejects(updater.install(metadata(), version), /não confere/);
  assert.equal(launched.length, 0);
  assert.deepEqual(await readdir(base), ['instalado']);
});

test('recusa SHA-256 divergente antes de baixar o executável', async (context) => {
  let downloads = 0;
  const { updater } = await fixture(context, { fetcher: async () => { downloads += 1; return new Response('0'.repeat(64) + '  ' + name); } });
  await assert.rejects(updater.install(metadata(), version), /SHA-256 publicado não confere/);
  assert.equal(downloads, 1);
});

test('recusa metadados sem hash, com arquitetura errada, tamanho excessivo ou endereço de outro repositório', async (context) => {
  const { updater, fetched } = await fixture(context);
  for (const change of [
    (item) => { delete item.assets[0].digest; },
    (item) => { item.assets[0].name = name.replace('x64', 'arm64'); },
    (item) => { item.assets[0].size = 1024 ** 3; },
    (item) => { item.assets[0].browser_download_url = url.replace('natatgh', 'outro'); },
    (item) => { item.assets.pop(); },
  ]) {
    const item = metadata(); change(item);
    await assert.rejects(updater.install(item, version), /não estão disponíveis/);
  }
  assert.equal(fetched.length, 0);
});

test('não segue redirecionamento para HTTP ou para outro servidor', async (context) => {
  for (const location of ['http://github.com/inseguro', 'https://exemplo.invalid/pacote', 'https://usuario:senha@github.com/pacote']) {
    let requests = 0;
    const { updater } = await fixture(context, { fetcher: async () => { requests += 1; return new Response(null, { status: 302, headers: { location } }); } });
    await assert.rejects(updater.install(metadata(), version), /Endereço/);
    assert.equal(requests, 1);
  }
});

test('segue o redirecionamento oficial do GitHub e mantém a validação do conteúdo', async (context) => {
  const { updater, launched } = await fixture(context, { fetcher: async (address) => {
    if (address.startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/test/' + address.split('/').at(-1) } });
    return new Response(address.endsWith('.sha256') ? digest + '  ' + name : content);
  } });
  await updater.install(metadata(), version);
  assert.equal(launched.length, 1);
});

test('pedidos simultâneos não iniciam dois downloads', async (context) => {
  const { updater, launched } = await fixture(context);
  const results = await Promise.allSettled([updater.install(metadata(), version), updater.install(metadata(), version)]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(launched.length, 1);
});

test('recusa download acima do limite mesmo sem Content-Length', async (context) => {
  const { updater, launched } = await fixture(context, { fetcher: async () => new Response('x'.repeat(4097)) });
  await assert.rejects(updater.install(metadata(), version), /maior que o limite/);
  assert.equal(launched.length, 0);
});

test('não instala no ensaio, em outro sistema ou numa cópia sem instalar', async (context) => {
  const rehearsal = await fixture(context, { isRehearsing: () => true });
  await assert.rejects(rehearsal.updater.install(metadata(), version), /ensaio/);
  const portable = await fixture(context);
  await rm(join(portable.target, '.nitido-instalado'));
  assert.equal(await portable.updater.available(), false);
  await assert.rejects(portable.updater.install(metadata(), version), /sem instalar/);
  const other = await fixture(context, { platform: 'linux' });
  assert.equal(await other.updater.available(), false);
});

test('falha ao iniciar o processo separado limpa o download e permite tentar de novo', async (context) => {
  const { updater, base } = await fixture(context, { launch: async () => { throw new Error('sem processo'); } });
  await assert.rejects(updater.install(metadata(), version), /sem processo/);
  assert.deepEqual(await readdir(base), ['instalado']);
  await assert.rejects(updater.install(metadata(), version), /sem processo/);
});

test('o processo separado confere de novo o instalador, instala silenciosamente e reabre', async (context) => {
  const { updater, launched, target } = await fixture(context);
  await updater.install(metadata(), version);
  const steps = [];
  await applyUpdate(launched[0], {
    delay: async () => { steps.push('esperou'); },
    execute: async (file, args, options) => { steps.push('instalou'); assert.equal(file, launched[0].setup); assert.deepEqual(args, ['/silencioso']); assert.equal(options.env.NITIDO_DESTINO, target); },
    reopen: async (root) => { steps.push('reabriu'); assert.equal(root, target); },
  });
  assert.deepEqual(steps, ['esperou', 'instalou', 'reabriu']);
  assert.deepEqual(JSON.parse(await readFile(join(target, 'atualizacao-resultado.json'))), { version, status: 'complete' });
  await writeFile(launched[0].setup, 'mudou');
  await assert.rejects(applyUpdate(launched[0], { execute: async () => assert.fail('não pode executar') }), /mudou/);
});

test('se a instalação falhar, recupera os arquivos anteriores, reabre e registra o erro', async (context) => {
  const { updater, launched, target } = await fixture(context);
  await updater.install(metadata(), version);
  let reopened = false;
  await assert.rejects(applyUpdate(launched[0], {
    delay: async () => {}, execute: async () => { await writeFile(join(target, 'NitidoPC.exe'), 'alterado'); throw new Error('arquivo ocupado'); }, reopen: async () => { reopened = true; },
  }), /arquivo ocupado/);
  assert.equal(reopened, true);
  assert.equal(await readFile(join(target, 'NitidoPC.exe'), 'utf8'), 'fixture');
  assert.equal(await updater.failure(version), 'arquivo ocupado');
  assert.equal(await updater.failure('0.5.0-beta.10'), null);
  assert.equal((await updater.install(metadata(), version)).started, true);
  assert.equal(await updater.failure(version), null);
});

test('a preferência de procurar versões não autoriza instalação automática', async () => {
  let saved = { auto: true };
  const installed = [];
  const releases = createReleases({ current: '0.5.0-beta.8', previous: async () => null,
    store: { load: async () => saved, save: async (next) => { saved = next; } },
    fetcher: async () => ({ ok: true, json: async () => [{ tag_name: 'v' + version, draft: false, ...metadata() }] }),
    updater: { available: async () => true, install: async (...args) => { installed.push(args); return { started: true, version }; } },
  });
  await releases.check({ automatic: true });
  await assert.rejects(releases.install({ automatic: true }), /Ative/);
  await releases.choose({ autoUpdate: true });
  assert.equal(saved.auto, true);
  assert.equal((await releases.install({ automatic: true })).started, true);
  assert.equal(installed.length, 1);
  await releases.choose({ auto: false });
  assert.equal(saved.autoUpdate, false);
});
