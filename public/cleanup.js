import { badge, byId, bytes, element, files, request, status, text } from './api-client.js';
import { blocks } from './pixel.js';
import { restoreAll, restoreSummary } from './restore.js';
import { withTerminal } from './terminal.js';

// Rows shown after a cleanup; the full list is on the Lixeira screen.
const movedLimit = 200;
const selectionBlocks = 24;
// The server forgets a preview after 15 minutes.
const previewAge = 14 * 60 * 1000;

let analyzedAt = 0;

let plan = null;
let working = false;
let lastResult = null;
const selected = new Set();
// Categories chosen as a whole, including the files that are not listed.
const whole = new Set();

const allItems = () => plan.categories.flatMap((category) => category.items);
const total = (items) => items.reduce((value, item) => value + item.bytes, 0);

function selection() {
  const result = { count: 0, size: 0, itemIds: [], categoryIds: [], unlisted: false };
  for (const category of plan?.categories || []) {
    if (whole.has(category.id)) {
      result.categoryIds.push(category.id);
      result.count += category.files;
      result.size += category.bytes;
      result.unlisted = result.unlisted || category.truncated;
    } else {
      const items = category.items.filter((item) => selected.has(item.id));
      result.itemIds.push(...items.map((item) => item.id));
      result.count += items.length;
      result.size += total(items);
    }
  }
  return result;
}

function updateSelection() {
  const { count, size } = selection();
  text('selection-size', bytes(size));
  text('selection-count', files(count));
  const all = plan ? total(plan.categories) : 0;
  const lit = size && all ? Math.max(1, Math.round((size / all) * selectionBlocks)) : 0;
  blocks(byId('selection-blocks'), selectionBlocks, (index) => (index < lit ? 'junk' : 'off'));
  document.dispatchEvent(new CustomEvent('nitido:selecao', { detail: { count, size } }));
  byId('review').hidden = false;
  byId('review').disabled = working || count === 0;
  byId('analyze').disabled = working;
  byId('confirm').hidden = true;
  for (const category of plan?.categories || []) {
    const box = byId('all-' + category.id);
    if (!box) continue;
    const marked = category.items.filter((item) => selected.has(item.id)).length;
    box.checked = whole.has(category.id) || (!category.truncated && marked > 0 && marked === category.items.length);
    box.indeterminate = !box.checked && marked > 0;
  }
}

function toggle(id, checked) {
  if (checked) selected.add(id);
  else selected.delete(id);
}

function fileRow(category, item) {
  const box = element('input', { type: 'checkbox', checked: selected.has(item.id) });
  box.dataset.item = item.id;
  box.addEventListener('change', () => {
    toggle(item.id, box.checked);
    const left = !box.checked && whole.delete(category.id) && category.truncated;
    updateSelection();
    status('cleanup-status', left ? 'A área deixou de estar inteira: agora só vão os arquivos marcados na lista.' : '');
  });
  const date = new Date(item.modifiedAt).toLocaleDateString('pt-BR');
  return element('li', {}, element('label', {}, box,
    element('span', { className: 'file-name', textContent: item.relative }),
    element('span', { className: 'file-meta', textContent: date + ' · ' + bytes(item.bytes) })));
}

const leftLabels = {
  recent: (count) => files(count) + ' mexidos há menos de ' + plan.minimumAgeDays + ' dias',
  links: (count) => count + (count === 1 ? ' atalho para outra pasta' : ' atalhos para outras pastas'),
  shared: (count) => files(count) + ' ligados a outro lugar do disco',
  names: (count) => count + ' com nome terminado em ponto ou espaço',
  unreadable: (count) => count + ' que o Windows não deixou ler',
};

/** What was seen in the area and is not offered, with the reason. */
function leftOut(category) {
  const parts = Object.entries(category.left || {}).filter(([, count]) => count > 0)
    .map(([reason, count]) => leftLabels[reason](count));
  return parts.length ? element('p', { className: 'file-meta', textContent: 'Ficaram de fora: ' + parts.join(' · ') + '.' }) : '';
}

function categoryCard(category) {
  const all = element('input', { type: 'checkbox', id: 'all-' + category.id, disabled: !category.items.length });
  const list = element('ul', { className: 'file-list' }, ...category.items.map((item) => fileRow(category, item)));
  all.addEventListener('change', () => {
    if (all.checked) whole.add(category.id);
    else whole.delete(category.id);
    category.items.forEach((item) => toggle(item.id, all.checked));
    list.querySelectorAll('input').forEach((box) => { box.checked = all.checked; });
    updateSelection();
    status('cleanup-status', '');
  });
  let summary = category.available ? files(category.files) :
    'Não encontrada neste computador ou redirecionada.';
  if (category.partial) summary += ' · leitura parcial';
  if (category.truncated) summary += ' · marcada, vai inteira';
  const card = element('article', { className: 'category' },
    element('label', { className: 'category-title' }, all,
      element('span', { className: 'category-name' }, element('strong', { textContent: category.label }),
        element('span', { className: 'file-meta', textContent: category.description })),
      element('strong', { className: 'category-size', textContent: category.available ? bytes(category.bytes) : '—' })),
    element('p', { className: 'file-meta', textContent: summary }), leftOut(category));
  if (category.items.length) {
    const shown = category.truncated ? ' (os ' + category.items.length + ' maiores)' : '';
    card.append(element('details', {}, element('summary', { textContent: 'Revisar arquivos' + shown }), list));
  }
  return card;
}

/** Everything found comes marked: only old temporary files and caches, and all of it can be restored. */
function markAll() {
  for (const category of plan.categories) {
    if (!category.items.length) continue;
    whole.add(category.id);
    category.items.forEach((item) => selected.add(item.id));
  }
}

export async function analyze(anchor = 'cleanup-status') {
  if (working) throw new Error('Aguarde a operação em andamento terminar.');
  working = true;
  plan = null;
  selected.clear();
  whole.clear();
  byId('plan').hidden = true;
  updateSelection();
  status('cleanup-status', 'Procurando arquivos que podem ser revisados…');
  try {
    plan = await withTerminal(anchor, 'VARRENDO', () => request('/api/cleanup/preview', {}), 'work', true);
    analyzedAt = Date.now();
    // A cancelled scan is only shown: the person marks what they want from the partial list.
    if (!plan.cancelled) markAll();
    const found = allItems();
    const count = plan.categories.reduce((value, category) => value + category.files, 0);
    text('found-size', bytes(total(plan.categories)));
    let detail = files(count) + ' sem alterações há pelo menos ' + plan.minimumAgeDays + ' dias. Estimativa: nada foi movido.';
    text('found-detail', detail);
    byId('categories').replaceChildren(...plan.categories.map(categoryCard));
    byId('plan').hidden = false;
    const empty = found.length ? '' : 'Nenhum arquivo elegível agora.';
    status('cleanup-status', plan.cancelled ? 'Análise cancelada: o resultado é parcial e nada veio marcado.' : empty);
    badge('limpeza', count > 0);
    document.dispatchEvent(new CustomEvent('nitido:analise', { detail: plan }));
    return plan;
  } catch (error) {
    status('cleanup-status', error.message || 'Análise indisponível.', true);
    throw error;
  } finally {
    working = false;
    updateSelection();
  }
}

async function review() {
  if (Date.now() - analyzedAt > previewAge) {
    await analyze();
    status('cleanup-status', 'A análise tinha vencido e foi refeita. Confira e aperte Limpar.');
    return;
  }
  const { count, size, unlisted } = selection();
  if (!count) return;
  let question = 'Enviar ' + files(count) + ' (' + bytes(size) + ') para a Lixeira do Windows?';
  if (unlisted) question += ' Isso inclui arquivos que não aparecem na lista.';
  if (count > plan.maxSelection) {
    question += ' Nesta rodada vão até ' + files(plan.maxSelection) + '; analise de novo para o restante.';
  }
  text('confirm-text', question + ' Você poderá restaurar em seguida. O que não couber no limite da Lixeira fica no lugar.');
  byId('review').hidden = true;
  byId('confirm').hidden = false;
  byId('confirm-yes').focus();
}

function movedRow(item) {
  const button = element('button', { type: 'button', className: 'button secondary', textContent: 'Restaurar' });
  const note = element('span', { className: 'file-meta', textContent: item.category + ' · ' + bytes(item.bytes) });
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await request('/api/trash/restore', { itemId: item.id });
      button.textContent = 'Restaurado';
      status('result-status', 'Restaurado no local original: ' + item.relative);
    } catch (error) {
      button.disabled = false;
      status('result-status', error.message, true);
    }
  });
  const entry = element('li', {}, element('div', {},
    element('span', { className: 'file-name', textContent: item.relative }), note), button);
  entry.dataset.item = item.id;
  return entry;
}

function showMoved(result) {
  const rows = result.moved.slice(0, movedLimit).map(movedRow);
  if (result.moved.length > movedLimit) {
    rows.push(element('li', { textContent: 'Mostrando ' + movedLimit + ' de ' + result.moved.length + '. "Restaurar tudo" inclui os demais.' }));
  }
  byId('moved').replaceChildren(...rows);
  byId('moved-wrap').hidden = result.moved.length === 0;
  lastResult = result;
  byId('restore-batch').hidden = result.moved.length === 0;
  byId('restore-batch').disabled = false;
}

function present(result) {
  const { volume } = result;
  text('measure-selected', bytes(result.selected.bytes) + ' · ' + files(result.selected.files));
  text('measure-moved', bytes(result.movedBytes) + ' · ' + files(result.moved.length));
  text('measure-before', bytes(volume.before?.freeBytes));
  text('measure-after', bytes(volume.after?.freeBytes));
  let freed = 'Não foi possível medir.';
  if (Number.isFinite(volume.freedBytes)) {
    const sign = volume.freedBytes < 0 ? '−' : '+';
    freed = sign + bytes(Math.abs(volume.freedBytes));
  }
  text('measure-freed', freed);
  showMoved(result);
  byId('skipped').replaceChildren(...result.skipped.map((item) => element('li', {}, element('div', {},
    element('span', { className: 'file-name', textContent: item.relative }),
    element('span', { className: 'file-meta', textContent: item.reason })))));
  byId('skipped-wrap').hidden = result.skipped.length === 0;
  text('measure-recovered', result.moved.length ? 'Nenhum ainda: está na Lixeira' : 'Nenhum: nada foi movido');
  const reasons = new Map();
  for (const item of result.skipped) reasons.set(item.reason, (reasons.get(item.reason) || 0) + 1);
  text('skipped-summary', [...reasons].map(([reason, count]) => files(count) + ': ' + reason).join(' '));
  const notes = [];
  if (result.remaining) notes.push('Ficaram para a próxima rodada: ' + files(result.remaining) + '. Analise novamente.');
  if (!result.historySaved) notes.push('Parte do histórico não pôde ser gravada. O que não aparecer na tela Lixeira, restaure pela Lixeira do Windows.');
  status('result-status', notes.join(' '), !result.historySaved);
  byId('cleanup-result').hidden = false;
  byId('cleanup-result').scrollIntoView({ block: 'start' });
}

async function restoreLast() {
  const button = byId('restore-batch');
  button.disabled = true;
  status('result-status', 'Restaurando…');
  const outcome = await withTerminal('result-status', 'RESTAURANDO',
    () => restoreAll(lastResult.batchId, (message) => status('result-status', message)));
  const known = !outcome.failure && outcome.historySaved && lastResult.historySaved;
  const complete = known && !outcome.skipped.length;
  if (known) {
    const left = new Set(outcome.skipped.map((item) => item.id));
    byId('moved').querySelectorAll('li[data-item]').forEach((entry) => {
      if (left.has(entry.dataset.item)) return;
      const control = entry.querySelector('button');
      control.disabled = true;
      control.textContent = 'Restaurado';
    });
  }
  button.disabled = complete;
  status('result-status', restoreSummary(outcome), !complete);
}

async function execute() {
  const { itemIds, categoryIds } = selection();
  working = true;
  updateSelection();
  status('cleanup-status', 'Conferindo os arquivos e enviando para a Lixeira… Muitos arquivos podem levar alguns minutos.');
  try {
    const result = await withTerminal('cleanup-status', 'ENVIANDO À LIXEIRA',
      () => request('/api/cleanup/execute', { planId: plan.planId, itemIds, categoryIds }));
    plan = null;
    selected.clear();
    whole.clear();
    byId('plan').hidden = true;
    badge('limpeza', false);
    status('cleanup-status', 'Concluído. Analise de novo para uma nova rodada.');
    present(result);
    document.dispatchEvent(new Event('nitido:limpeza'));
  } catch (error) {
    status('cleanup-status', error.message || 'A limpeza não foi concluída.', true);
  } finally {
    working = false;
    updateSelection();
  }
}

/** Opening the screen without a scan starts one; a finished result stays on screen. */
export function openCleanup() {
  if (!plan && !working && byId('cleanup-result').hidden) analyze().catch(() => {});
}

/** From the first screen: goes to the list and asks for the confirmation there. */
export function askToClean() {
  window.addEventListener('hashchange', () => review().catch(() => {}), { once: true });
  location.hash = '#limpeza';
}

const ask = () => review().catch(() => {});
const again = () => analyze().catch(() => {});

export function setupCleanup() {
  byId('analyze').addEventListener('click', again);
  byId('review').addEventListener('click', ask);
  byId('confirm-yes').addEventListener('click', execute);
  byId('confirm-no').addEventListener('click', () => { updateSelection(); byId('review').focus(); });
  byId('restore-batch').addEventListener('click', restoreLast);
}
