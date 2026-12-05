/** New versions: the question on Início, the card in Ferramentas and the notes after an update. */
import { byId, element, request, status, text } from './api-client.js';
import { mascot, sprite } from './pixel.js';

const longDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' });
let latest = null;
let dismissed = false;
let returnTo = null;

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
    : [action('Abrir página de download', 'primary', () => openOutside('open')),
      action('Depois', 'secondary', () => { dismissed = true; notice(); })]));
}

function present(answer) {
  latest = answer;
  text('version-current', answer.current);
  byId('version-auto').checked = answer.auto === true;
  byId('version-open').hidden = !answer.found;
  notice();
}

async function choose(auto) {
  try {
    present(await request('/api/version/choose', { auto }));
    if (auto) present(await request('/api/version/check', { automatic: true }));
  } catch (error) {
    status('version-status', error.message || 'Não foi possível guardar a escolha.', true);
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
  } catch (error) {
    status('version-status', error.message || 'Busca indisponível.', true);
  } finally {
    byId('version-check').disabled = false;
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
    if (answer.auto) present(await request('/api/version/check', { automatic: true }));
  } catch (error) {
    // Opening goes on without it; the reason waits on the Ferramentas screen.
    status('version-status', error.message || 'Não foi possível verificar a versão.', true);
  }
}
