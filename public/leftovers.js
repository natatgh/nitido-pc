import { byId, bytes, element, files, request, status, text } from './api-client.js';
import { blocks } from './pixel.js';
import { withTerminal } from './terminal.js';

const selectionBlocks = 24;
let scan = null;
let working = false;
const selected = new Set();

const total = (items) => items.reduce((value, item) => value + item.bytes, 0);
const chosen = () => (scan?.folders || []).filter((folder) => selected.has(folder.id));

function update() {
  const items = chosen();
  const size = total(items);
  text('rest-selected', bytes(size));
  text('rest-count', items.length === 1 ? '1 pasta' : items.length + ' pastas');
  const lit = size ? Math.max(1, Math.round((size / total(scan.folders)) * selectionBlocks)) : 0;
  blocks(byId('rest-blocks'), selectionBlocks, (index) => (index < lit ? 'junk' : 'off'));
  byId('rest-review').hidden = false;
  byId('rest-review').disabled = working || items.length === 0;
  byId('rest-confirm').hidden = true;
  byId('rest-search').disabled = working;
}

function card(folder) {
  const box = element('input', { type: 'checkbox' });
  box.addEventListener('change', () => {
    if (box.checked) selected.add(folder.id);
    else selected.delete(folder.id);
    update();
  });
  const meta = folder.area + ' · ' + files(folder.files) + ' · parada desde ' + new Date(folder.since).toLocaleDateString('pt-BR');
  return element('li', { className: 'package' }, element('label', {}, box, element('div', {},
    element('span', { className: 'file-name', textContent: folder.name }),
    element('span', { className: 'file-meta', textContent: meta }))),
  element('span', { className: 'category-size', textContent: bytes(folder.bytes) }),
  element('details', { className: 'sample' }, element('summary', { textContent: 'O que tem dentro' }),
    element('p', { className: 'file-meta', textContent: folder.path }),
    element('ul', {}, ...folder.sample.map((name) => element('li', { textContent: name })))));
}

async function search() {
  working = true;
  byId('rest-search').disabled = true;
  byId('rest-result').hidden = true;
  byId('rest-outcome').hidden = true;
  status('rest-status', 'Comparando as pastas com os programas instalados. Pode levar um minuto…');
  try {
    scan = await withTerminal('rest-status', 'PROCURANDO RESTOS',
      () => request('/api/leftovers/find', { days: Number(byId('rest-age').value) }), 'work', true);
    selected.clear();
    working = false;
    byId('rest-items').replaceChildren(...scan.folders.map(card));
    byId('rest-result').hidden = scan.folders.length === 0;
    if (scan.folders.length) update();
    const found = scan.folders.length ? scan.folders.length + ' pastas sem dono aparente. Nada foi marcado.' : 'Nenhuma pasta com cara de resto.';
    const partial = scan.cancelled ? ' Busca cancelada: o resultado é parcial.' : (scan.partial ? ' Busca parcial.' : '');
    status('rest-status', found + partial);
  } catch (error) {
    status('rest-status', error.message, true);
  } finally {
    working = false;
    byId('rest-search').disabled = false;
  }
}

async function send() {
  const folderIds = [...selected];
  working = true;
  update();
  status('rest-status', 'Conferindo e enviando para a Lixeira…');
  try {
    const result = await withTerminal('rest-status', 'ENVIANDO À LIXEIRA',
      () => request('/api/leftovers/remove', { scanId: scan.scanId, folderIds }));
    byId('rest-result').hidden = true;
    text('rest-outcome-text', files(result.moved) + ' (' + bytes(result.movedBytes) + ') enviados à Lixeira.' +
      (result.skippedCount ? ' ' + files(result.skippedCount) + ' ficaram no lugar.' : '') +
      (result.historySaved ? '' : ' O histórico não pôde ser gravado: para restaurar, use a Lixeira do Windows.'));
    byId('rest-skipped').replaceChildren(...result.skipped.map((item) => element('li', {}, element('div', {},
      element('span', { className: 'file-name', textContent: item.name }),
      element('span', { className: 'file-meta', textContent: item.reason })))));
    byId('rest-outcome').hidden = false;
    status('rest-status', 'Concluído.');
    working = false;
    byId('rest-search').disabled = false;
  } catch (error) {
    working = false;
    update();
    status('rest-status', error.message, true);
  }
}

function review() {
  const items = chosen();
  text('rest-confirm-text', 'Enviar ' + (items.length === 1 ? '1 pasta' : items.length + ' pastas') + ' (' + bytes(total(items)) +
    ') para a Lixeira? Podem guardar configurações ou jogos salvos de algo que você ainda usa.');
  byId('rest-review').hidden = true;
  byId('rest-confirm').hidden = false;
  byId('rest-yes').focus();
}

export function setupLeftovers() {
  byId('rest-search').addEventListener('click', search);
  byId('rest-review').addEventListener('click', review);
  byId('rest-yes').addEventListener('click', send);
  byId('rest-no').addEventListener('click', update);
}
