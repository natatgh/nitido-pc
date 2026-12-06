import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { notes as shipped } from '../src/notes.js';
import { createReleases, newestAfter } from '../src/releases.js';
import { localServer } from '../src/server.js';

const release = (tag, extra = {}) => ({ tag_name: tag, draft: false, ...extra });

function memoryStore(initial = {}) {
  let saved = initial;
  return { load: async () => saved, save: async (next) => { saved = next; } };
}

function service({ list = [], saved, current = '0.5.0-beta.5', ...rest } = {}) {
  const asked = [];
  const opened = [];
  const releases = createReleases({
    current,
    previous: async () => null,
    store: memoryStore(saved),
    fetcher: async (url, options) => {
      asked.push({ url, options });
      return { ok: true, json: async () => list };
    },
    open: async (url) => opened.push(url),
    ...rest,
  });
  return { releases, asked, opened };
}

test('escolhe a maior versão acima da instalada, contando as betas', () => {
  const list = [release('v0.5.0-beta.5'), release('v0.5.0-beta.10'), release('v0.5.0-beta.9'), release('v0.4.9')];
  assert.equal(newestAfter(list, '0.5.0-beta.5'), '0.5.0-beta.10');
  assert.equal(newestAfter([...list, release('v0.5.0')], '0.5.0-beta.5'), '0.5.0');
  assert.equal(newestAfter(list, '0.5.0-beta.10'), null);
});

test('ignora rascunhos, nomes fora do padrão e, na versão estável, as betas', () => {
  assert.equal(newestAfter([release('v9.0.0', { draft: true }), release('v9.0.0&calc'), release('latest'), release(null), null], '0.5.0'), null);
  assert.equal(newestAfter([release('v0.6.0-beta.1')], '0.5.0'), null);
  assert.equal(newestAfter([release('v0.6.0')], '0.5.0'), '0.6.0');
});

test('sem a pessoa aceitar, abrir o app não usa a internet', async () => {
  for (const saved of [{}, { auto: false }]) {
    const { releases, asked } = service({ saved, list: [release('v9.0.0')] });
    const answer = await releases.check({ automatic: true });
    assert.equal(asked.length, 0);
    assert.equal(answer.found, null);
  }
});

test('guarda a escolha e então verifica ao abrir', async () => {
  const { releases, asked } = service({ list: [release('v0.5.0-beta.6')] });
  assert.deepEqual(await releases.read(), { current: '0.5.0-beta.5', auto: null, autoUpdate: false, canInstall: false, updateError: null, found: null, news: null });

  await releases.choose({ auto: true });
  const answer = await releases.check({ automatic: true });

  assert.deepEqual(answer, { current: '0.5.0-beta.5', auto: true, autoUpdate: false, canInstall: false, updateError: null, found: '0.5.0-beta.6', news: null });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, 'https://api.github.com/repos/natatgh/nitido-pc/releases?per_page=30');
  assert.equal(asked[0].options.headers['User-Agent'], 'nitido-pc');
  assert.equal(asked[0].options.redirect, 'error');
});

test('a busca pedida no botão funciona mesmo com a verificação automática desligada', async () => {
  const { releases, asked } = service({ saved: { auto: false }, list: [release('v0.5.0-beta.6')] });
  assert.equal((await releases.check()).found, '0.5.0-beta.6');
  assert.equal(asked.length, 1);
});

test('só aceita sim ou não como escolha', async () => {
  const { releases } = service();
  for (const auto of [undefined, 'sim', 1]) await assert.rejects(releases.choose({ auto }), /Escolha/);
});

test('avisa quando o GitHub não responde', async () => {
  for (const fetcher of [async () => { throw new Error('rede'); }, async () => ({ ok: false }), async () => ({ ok: true, json: async () => ({}) })]) {
    const { releases } = service({ fetcher });
    await assert.rejects(releases.check(), /Não foi possível consultar/);
  }
});

test('abre só a página montada pelo app para a versão encontrada', async () => {
  const { releases, opened } = service({ list: [release('v0.5.0-beta.6', { html_url: 'https://exemplo.invalid/x' })] });
  await assert.rejects(releases.open({ url: 'https://exemplo.invalid' }), /Procure/);
  await releases.check();

  await releases.open({ url: 'https://exemplo.invalid' });

  assert.deepEqual(opened, ['https://github.com/natatgh/nitido-pc/releases/tag/v0.5.0-beta.6']);
});

test('um arquivo de preferência ilegível volta a perguntar, sem usar a internet', async () => {
  const store = { load: async () => { throw new Error('ilegível'); }, save: async () => {} };
  const { releases, asked } = service({ store });
  assert.equal((await releases.check({ automatic: true })).auto, null);
  assert.equal(asked.length, 0);
});

const history = ['0.5.0-beta.8', '0.5.0-beta.7', '0.5.0-beta.6'].map((version) => ({ version }));

test('depois de uma atualização, mostra as novidades até a pessoa confirmar', async () => {
  const { releases, asked } = service({ current: '0.5.0-beta.7', previous: async () => '0.5.0-beta.5', notes: history });

  const { news } = await releases.read();
  assert.equal(news.from, '0.5.0-beta.5');
  assert.deepEqual(news.entries.map((entry) => entry.version), ['0.5.0-beta.7', '0.5.0-beta.6']);
  assert.ok((await releases.read()).news);

  await releases.seen();

  assert.equal((await releases.read()).news, null);
  assert.equal(asked.length, 0);
});

test('em uma instalação nova não há o que contar, e a próxima atualização conta', async () => {
  const store = memoryStore();
  const first = service({ current: '0.5.0-beta.6', store, notes: history });
  assert.equal((await first.releases.read()).news, null);

  const later = service({ current: '0.5.0-beta.7', store, notes: history });

  assert.equal((await later.releases.read()).news.from, '0.5.0-beta.6');
});

test('a versão do pacote tem as suas novidades escritas', async () => {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(shipped[0].version, version);
  for (const entry of shipped) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(entry.sections.every((section) => section.items.length));
  }
});

test('o painel só consulta versões para quem tem a chave', async (context) => {
  const calls = [];
  const releases = { read: async () => { calls.push('read'); return { current: '1.0.0', auto: null, found: null }; } };
  const server = localServer({ token: 'segredo-de-teste', releases, report: { observe: async () => {} } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = (token) => fetch(origin + '/api/version/read', {
    method: 'POST', body: '{}', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Nitido-Token': token },
  });

  assert.equal((await post('outra')).status, 403);
  assert.equal((await post('segredo-de-teste')).status, 200);
  assert.deepEqual(calls, ['read']);
  assert.match((await fetch(origin + '/version.js')).headers.get('content-type'), /javascript/);
});
