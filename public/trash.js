import { badge, byId, bytes, element, files, request, status, text } from './api-client.js';
import { holdToConfirm } from './hold.js';
import { restoreAll, restoreSummary } from './restore.js';
import { openTerminal, withTerminal } from './terminal.js';

const when = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
// Individual rows per cleanup; the rest comes back with "Restaurar tudo".
const rowLimit = 200;
const opened = new Set();

function row(item) {
  const detail = item.label + ' · ' + bytes(item.bytes) + ' · ' + when.format(new Date(item.movedAt)) +
    (item.available ? '' : ' · não está mais na Lixeira');
  const button = element('button', { type: 'button', className: 'button', textContent: 'Restaurar', disabled: !item.available });
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await request('/api/trash/restore', { itemId: item.id });
      await loadTrash('Restaurado no local original: ' + result.name +
        (result.historySaved ? '' : '. O histórico não pôde ser atualizado.'));
    } catch (error) {
      button.disabled = false;
      status('trash-status', error.message, true);
    }
  });
  return element('li', {}, element('div', {},
    element('span', { className: 'file-name', textContent: item.path }),
    element('span', { className: 'file-meta', textContent: detail })), button);
}

function groupFiles(batchId, items) {
  const list = element('ul', { className: 'file-list outcome' });
  const details = element('details', { open: opened.has(batchId) },
    element('summary', { textContent: 'Ver arquivos' }), list);
  // Rows are only built when the group is opened.
  const fill = () => {
    if (!details.open || list.childElementCount) return;
    list.append(...items.slice(0, rowLimit).map(row));
    if (items.length > rowLimit) {
      list.append(element('li', { textContent: 'Mostrando ' + rowLimit + ' de ' + items.length + '. Use "Restaurar tudo" para os demais.' }));
    }
  };
  details.addEventListener('toggle', () => {
    if (details.open) opened.add(batchId);
    else opened.delete(batchId);
    fill();
  });
  fill();
  return details;
}

function group([batchId, items]) {
  if (items.length === 1) return row(items[0]);
  const size = items.reduce((total, item) => total + item.bytes, 0);
  const available = items.filter((item) => item.available).length;
  let detail = files(items.length) + ' · ' + bytes(size) + ' · ' + when.format(new Date(items[0].movedAt));
  if (available < items.length) detail += ' · fora da Lixeira: ' + files(items.length - available);
  const button = element('button', { type: 'button', className: 'button primary restore-all', textContent: 'Restaurar tudo', disabled: !available });
  button.addEventListener('click', async () => {
    button.disabled = true;
    status('trash-status', 'Restaurando…');
    const outcome = await withTerminal('trash-status', 'RESTAURANDO',
      () => restoreAll(batchId, (message) => status('trash-status', message)));
    await loadTrash(restoreSummary(outcome), Boolean(outcome.failure || outcome.skipped.length || !outcome.historySaved));
  });
  return element('li', { className: 'batch' }, element('div', {},
    element('strong', { textContent: items[0].label }),
    element('span', { className: 'file-meta', textContent: detail })), button, groupFiles(batchId, items));
}

function batches(items) {
  const grouped = new Map();
  for (const item of items) {
    if (!grouped.has(item.batchId)) grouped.set(item.batchId, []);
    grouped.get(item.batchId).push(item);
  }
  return [...grouped];
}

export async function loadTrash(message, isError = false) {
  status('trash-status', message || 'Lendo o histórico…', isError);
  try {
    const { items } = await request('/api/trash/list', {});
    const present = items.filter((item) => item.available);
    const past = items.filter((item) => !item.available);
    byId('trash-items').replaceChildren(...batches(present).map(group));
    byId('trash-empty').hidden = present.length > 0;
    byId('trash-history').hidden = past.length === 0;
    text('trash-history-title', 'Histórico fora da Lixeira · ' + files(past.length));
    byId('trash-history-items').replaceChildren(...batches(past).map(group));
    text('trash-total', bytes(present.reduce((total, item) => total + item.bytes, 0)));
    text('trash-count', files(present.length));
    badge('lixeira', present.length > 0);
    byId('trash-purge').disabled = !present.length;
    measure();
    status('trash-status', message || (items.length ? '' : 'Nada foi enviado à Lixeira pelo Nítido PC.'), isError);
  } catch (error) {
    status('trash-status', error.message, true);
  }
}

async function measure() {
  byId('bin-empty').disabled = true;
  try {
    const total = await request('/api/trash/info', {});
    text('bin-total', total.items ? bytes(total.bytes) + ' em ' + total.items + (total.items === 1 ? ' item.' : ' itens.') : 'Vazia. Não há arquivos para apagar.');
    byId('bin-empty').disabled = !total.items;
  } catch (error) {
    text('bin-total', error.message || 'Não foi possível medir.');
  }
}

function lock() {
  document.querySelectorAll('#lixeira button').forEach((button) => { button.disabled = true; });
}

async function purge() {
  lock();
  const terminal = openTerminal('trash-status', 'APAGANDO EM DEFINITIVO');
  const outcome = { deleted: 0, bytes: 0, failed: 0 };
  let message = '';
  try {
    let more = true;
    while (more) {
      status('trash-status', 'Apagando em definitivo… ' + files(outcome.deleted) + ' até agora.');
      const turn = await request('/api/trash/purge', { confirm: 'definitivo', skip: outcome.failed });
      outcome.deleted += turn.deleted;
      outcome.bytes += turn.bytes;
      outcome.failed += turn.failed;
      more = turn.remaining > 0 && turn.historySaved;
      if (!turn.historySaved) message = ' O histórico não pôde ser atualizado.';
    }
  } catch (error) {
    message = ' Parou antes do fim: ' + error.message;
  }
  let summary = 'Apagados em definitivo: ' + files(outcome.deleted) + ' (' + bytes(outcome.bytes) + ').';
  if (outcome.failed) summary += ' Ficaram na Lixeira: ' + files(outcome.failed) + '.';
  await terminal.close();
  byId('trash-refresh').disabled = false;
  await loadTrash(summary + message, Boolean(outcome.failed || message));
}

async function empty() {
  lock();
  status('trash-status', 'Esvaziando a Lixeira do Windows… pode levar alguns minutos.');
  let message;
  let failed = false;
  try {
    const result = await withTerminal('trash-status', 'ESVAZIANDO A LIXEIRA',
      () => request('/api/trash/empty', { confirm: 'definitivo' }));
    message = 'Lixeira esvaziada: ' + bytes(result.bytes) + ' em ' + result.items + (result.items === 1 ? ' item.' : ' itens.') +
      (result.historySaved ? '' : ' O histórico não pôde ser atualizado.');
  } catch (error) {
    message = error.message;
    failed = true;
  }
  byId('trash-refresh').disabled = false;
  await loadTrash(message, failed);
}

export function setupTrash() {
  holdToConfirm(byId('trash-purge'), purge);
  holdToConfirm(byId('bin-empty'), empty);
  byId('trash-refresh').addEventListener('click', () => loadTrash());
}
