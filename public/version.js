/** New versions: the question on Início, the card in Ferramentas and the notes after an update. */
import { byId, element, request, status, text } from './api-client.js';
import { mascot, sprite } from './pixel.js';
import { withTerminal } from './terminal.js';

const longDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' });
let latest = null;
let dismissed = false;
let returnTo = null;
let installing = false;
let retry = null;

function action(label, className, onClick) {
  const node = element('button', { type: 'button', className: 'button ' + className, textContent: label });
  node.addEventListener('click', onClick);
  return node;
}

/** The notice on Início: first the question, later only when there is something newer. */
function notice() {
  const ask = latest.auto === null;
  const show = !dismissed && (ask || Boolean(latest.found));
  byId('version-notice').hidden = !show;
  if (!show) return;
  text('version-notice-text', ask
    ? 'Quer que o Nítido PC procure versões novas ao abrir? Ele consulta o GitHub, que vê o seu endereço de internet, como em qualquer site. Nada sobre os seus arquivos é enviado.'
    : 'Versão ' + latest.found + ' disponível. Você está na ' + latest.current + '.');
  byId('version-notice-actions').replaceChildren(...(ask
    ? [action('Sim, procurar', 'primary', () => choose(true)), action('Não', 'secondary', () => choose(false))]
    : [latest.canInstall ? action('Atualizar agora', 'primary', () => install(false)) : action('Abrir página de download', 'primary', () => openOutside('open')),
      action('Depois', 'secondary', () => { dismissed = true; notice(); })]));
}

function present(answer) {
  latest = answer;
  text('version-current', answer.current);
  byId('version-auto').checked = answer.auto === true;
  byId('version-auto-update').checked = answer.autoUpdate === true;
  byId('version-auto-update').disabled = !answer.canInstall || installing;
  byId('version-install').hidden = !answer.found || !answer.canInstall;
  byId('version-open').hidden = !answer.found;
  notice();
}

async function choose(auto) {
  try {
    present(await request('/api/version/choose', { auto }));
    if (auto) {
      present(await request('/api/version/check', { automatic: true }));
      await maybeInstall();
    }
  } catch (error) {
    status('version-status', error.message || 'Não foi possível guardar a escolha.', true);
  }
}

async function chooseUpdate(autoUpdate) {
  try {
    clearTimeout(retry);
    present(await request('/api/version/choose', { autoUpdate }));
    if (autoUpdate) {
      present(await request('/api/version/check', { automatic: true }));
      await maybeInstall();
    }
  } catch (error) {
    status('version-status', error.message || 'Não foi possível guardar a escolha.', true);
  }
}

async function maybeInstall() {
  if (latest?.found && latest.autoUpdate && latest.canInstall) {
    if (latest.updateError) {
      status('version-status', 'A última atualização falhou: ' + latest.updateError + ' Tente pelo botão Atualizar agora.', true);
    } else await install(true);
  }
}

async function install(automatic) {
  if (installing || !latest?.found) return;
  installing = true;
  clearTimeout(retry);
  ['version-check', 'version-install', 'version-auto', 'version-auto-update'].forEach((id) => { byId(id).disabled = true; });
  status('version-status', 'Baixando e conferindo a atualização… O app vai reiniciar ao terminar.');
  byId('version-notice').hidden = false;
  text('version-notice-text', 'Baixando e conferindo a versão ' + latest.found + '. O app vai reiniciar para instalar e reabrir sozinho.');
  byId('version-notice-actions').replaceChildren();
  let started = false;
  try {
    const result = await withTerminal('version-status', 'ATUALIZANDO NÍTIDO PC',
      () => request('/api/version/install', { automatic }), 'update');
    started = result.started;
    status('version-status', 'Pacote conferido. Instalando a versão ' + result.version + ' e reabrindo o app…');
    text('version-notice-text', 'Pacote conferido. Instalando a versão ' + result.version + ' e reabrindo o app…');
    const watch = async () => {
      try {
        const answer = await request('/api/version/read', {});
        if (answer.updateError) {
          installing = false;
          present(answer);
          ['version-check', 'version-install', 'version-auto'].forEach((id) => { byId(id).disabled = false; });
          status('version-status', 'Não foi possível atualizar: ' + answer.updateError + ' Tente novamente pelo botão Atualizar agora.', true);
        } else setTimeout(watch, 2000);
      } catch {
        // The old local server disappears when the installer closes it.
      }
    };
    setTimeout(watch, 2000);
  } catch (error) {
    const waiting = automatic && error.status === 409;
    status('version-status', waiting ? 'Aguardando a tarefa em andamento terminar para atualizar…' : error.message, !waiting);
    if (waiting) text('version-notice-text', 'Versão ' + latest.found + ' pronta para baixar. Aguardando a tarefa em andamento terminar para atualizar.');
    else notice();
    if (waiting) retry = setTimeout(async () => {
      try { present(await request('/api/version/read', {})); await maybeInstall(); }
      catch (failure) { status('version-status', failure.message, true); }
    }, 5000);
  } finally {
    if (!started) {
      installing = false;
      ['version-check', 'version-install', 'version-auto', 'version-auto-update'].forEach((id) => { byId(id).disabled = false; });
      byId('version-auto-update').disabled = !latest.canInstall;
    }
  }
}

async function search() {
  byId('version-check').disabled = true;
  status('version-status', 'Consultando o GitHub…');
  try {
    dismissed = false;
    present(await request('/api/version/check', {}));
    status('version-status', latest.found
      ? 'Versão ' + latest.found + ' disponível.' : 'Nenhuma versão mais nova foi publicada.');
    await maybeInstall();
  } catch (error) {
    status('version-status', error.message || 'Busca indisponível.', true);
  } finally {
    byId('version-check').disabled = installing;
  }
}

async function openOutside(which) {
  try {
    await request('/api/version/' + which, {});
  } catch (error) {
    status('version-status', error.message || 'Não foi possível abrir o navegador.', true);
  }
}

function noteList(entry, several) {
  const after = entry.after.length ? [element('div', { className: 'news-after' },
    element('h3', { textContent: 'Faça isto após a atualização' }),
    element('ul', {}, ...entry.after.map(line)))] : [];
  return [
    ...(several ? [element('p', { className: 'eyebrow', textContent: 'Versão ' + entry.version })] : []),
    ...after,
    ...entry.sections.flatMap((section) => [
      element('h3', { className: 'news-section' }, section.title,
        element('span', { className: 'badge-state', textContent: String(section.items.length) })),
      element('ul', {}, ...section.items.map(line)),
    ]),
  ];
}

const line = (item) => element('li', {}, element('strong', { textContent: item.title }), element('p', { textContent: item.text }));

function showNews(entries, from) {
  if (!entries.length) return;
  const [newest] = entries;
  text('news-versions', (from ? 'Atualizado de ' + from + ' para ' + newest.version : 'Versão ' + newest.version) +
    ' · ' + longDate.format(new Date(newest.date)));
  byId('news-body').replaceChildren(...entries.flatMap((entry) => noteList(entry, entries.length > 1)));
  returnTo = document.activeElement;
  byId('news').hidden = false;
  // The window buttons on the top plate stay outside, so the program can still be closed.
  document.querySelector('.shell').inert = true;
  byId('news-body').scrollTop = 0;
  byId('news-ok').focus();
}

async function closeNews() {
  byId('news').hidden = true;
  document.querySelector('.shell').inert = false;
  returnTo?.focus?.();
  try {
    await request('/api/version/seen', {});
  } catch (error) {
    status('version-status', error.message || 'As novidades vão aparecer de novo.', true);
  }
}

export async function setupVersion() {
  byId('news-mascot').append(sprite(mascot('pronto'), 'mascot'));
  byId('news-ok').addEventListener('click', closeNews);
  byId('news-close').addEventListener('click', closeNews);
  byId('news-all').addEventListener('click', () => openOutside('changes'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !byId('news').hidden) closeNews();
  });
  byId('version-check').addEventListener('click', search);
  byId('version-open').addEventListener('click', () => openOutside('open'));
  byId('version-auto').addEventListener('change', (event) => choose(event.target.checked));
  byId('version-auto-update').addEventListener('change', (event) => chooseUpdate(event.target.checked));
  byId('version-install').addEventListener('click', () => install(false));
  byId('version-notes').addEventListener('click', async () => {
    try {
      showNews((await request('/api/version/notes', {})).entries);
    } catch (error) {
      status('version-status', error.message || 'Novidades indisponíveis.', true);
    }
  });
  try {
    const answer = await request('/api/version/read', {});
    present(answer);
    if (answer.news) showNews(answer.news.entries, answer.news.from);
    if (answer.auto) {
      present(await request('/api/version/check', { automatic: true }));
      await maybeInstall();
    }
  } catch (error) {
    // Opening goes on without it; the reason waits on the Ferramentas screen.
    status('version-status', error.message || 'Não foi possível verificar a versão.', true);
  }
}
