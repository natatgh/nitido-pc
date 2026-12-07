import { badge, byId, element, request, status, text } from './api-client.js';
import { appIcon, loadIcons } from './app-icons.js';
import { blocks } from './pixel.js';
import { openTerminal, withTerminal } from './terminal.js';

const pollEvery = 3000;
let timer = null;
let items = [];
let busy = false;
const selected = new Set();
let terminal = null;

/** The console stays open while the queue runs. */
function watch() {
  if (busy && !terminal) terminal = openTerminal('updates-status', 'ATUALIZANDO', 'updates');
  if (!busy && terminal) {
    terminal.close();
    terminal = null;
  }
}

const open = (item) => item.state === 'idle' || item.state === 'failed';
const labels = { idle: '', waiting: 'Na fila', running: 'Atualizando', done: 'Atualizado', failed: 'Falhou' };

function update() {
  const count = items.filter((item) => selected.has(item.id)).length;
  text('updates-selected', String(count));
  text('updates-count', count === 1 ? 'programa' : 'programas');
  const lit = count ? Math.max(1, Math.round((count / items.length) * 24)) : 0;
  blocks(byId('updates-blocks'), 24, (index) => (index < lit ? 'junk' : 'off'));
  byId('updates-review').hidden = false;
  byId('updates-review').disabled = busy || count === 0;
  const choosable = items.filter(open);
  const everyone = choosable.length > 0 && choosable.every((item) => selected.has(item.id));
  byId('updates-all').disabled = busy || choosable.length === 0;
  byId('updates-all').textContent = everyone ? 'Desmarcar todos' : 'Marcar todos';
  text('updates-bar-count', items.length + (items.length === 1 ? ' programa com versão nova' : ' programas com versão nova'));
  byId('updates-confirm').hidden = true;
}

function row(item) {
  const box = element('input', { type: 'checkbox', checked: selected.has(item.id), disabled: busy || !open(item) });
  box.dataset.package = item.id;
  box.addEventListener('change', () => {
    if (box.checked) selected.add(item.id);
    else selected.delete(item.id);
    update();
  });
  const detail = item.current + ' → ' + item.available + (item.message ? ' · ' + item.message : '');
  return element('li', { className: 'package ' + item.state }, element('label', {}, box, appIcon(item.id), element('div', {},
    element('span', { className: 'file-name', textContent: item.name }),
    element('span', { className: 'file-meta', textContent: detail }))),
  element('span', { className: 'badge-state', textContent: labels[item.state] }));
}

function present(result) {
  items = result.items;
  busy = result.busy;
  for (const item of items) if (!open(item)) selected.delete(item.id);
  byId('updates-items').replaceChildren(...items.map(row));
  byId('updates-result').hidden = items.length === 0;
  byId('updates-check').disabled = busy;
  badge('atualizacoes', items.some(open));
  update();
  watch();
  clearTimeout(timer);
  if (busy) timer = setTimeout(refresh, pollEvery);
}

const summary = () => (items.length ? items.length + (items.length === 1 ? ' programa com versão nova.' : ' programas com versão nova.') :
  'Tudo em dia, pelo que o winget conhece.');

async function refresh() {
  try {
    present(await request('/api/updates/list', {}));
    status('updates-status', busy ? 'Atualizando. Você pode usar as outras telas.' : 'Fim da rodada. Procure de novo para conferir.');
  } catch (error) {
    status('updates-status', error.message, true);
  }
}

async function check() {
  byId('updates-check').disabled = true;
  status('updates-status', 'Perguntando ao winget. Pode levar um minuto…');
  try {
    selected.clear();
    present(await withTerminal('updates-status', 'PERGUNTANDO AO WINGET', () => request('/api/updates/check', {}), 'updates'));
    status('updates-status', summary());
    loadIcons('/api/updates/icons');
  } catch (error) {
    byId('updates-check').disabled = false;
    status('updates-status', error.message, true);
  }
}

async function send() {
  const ids = [...selected];
  byId('updates-confirm').hidden = true;
  try {
    await request('/api/updates/update', { ids });
    selected.clear();
    await refresh();
  } catch (error) {
    status('updates-status', error.message, true);
    update();
  }
}

function review() {
  const names = items.filter((item) => selected.has(item.id)).map((item) => item.name);
  text('updates-confirm-text', 'Atualizar ' + names.length + (names.length === 1 ? ' programa' : ' programas') +
    '? O winget baixa o instalador de cada fornecedor, e ao atualizar você aceita os termos do programa. ' +
    'Feche os programas antes. Alguns pedem administrador.');
  byId('updates-review').hidden = true;
  byId('updates-confirm').hidden = false;
  byId('updates-yes').focus();
}

/** Shows what is already known; asking winget only happens on the button. */
export function openUpdates() {
  request('/api/updates/list', {}).then((result) => {
    if (!result.checked) return;
    present(result);
    loadIcons('/api/updates/icons');
  }).catch(() => {});
}

export function setupUpdates() {
  byId('updates-check').addEventListener('click', check);
  byId('updates-all').addEventListener('click', () => {
    const choosable = items.filter(open);
    if (choosable.every((item) => selected.has(item.id))) choosable.forEach((item) => selected.delete(item.id));
    else choosable.forEach((item) => selected.add(item.id));
    byId('updates-items').replaceChildren(...items.map(row));
    update();
  });
  byId('updates-review').addEventListener('click', review);
  byId('updates-yes').addEventListener('click', send);
  byId('updates-no').addEventListener('click', update);
}
