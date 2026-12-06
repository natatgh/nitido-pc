import { byId, bytes, element, files, missingParts, request, status, text } from './api-client.js';
import { measuring } from './diskmap.js';
import { blocks } from './pixel.js';
import { withTerminal } from './terminal.js';

const megabyte = 1024 ** 2;
const selectionBlocks = 24;

let scan = null;
let found = [];
let working = false;
const selected = new Set();

const total = (items) => items.reduce((value, item) => value + item.bytes, 0);
const chosen = () => found.filter((file) => selected.has(file.id));

function update() {
  const items = chosen();
  const size = total(items);
  text('big-selected', bytes(size));
  text('big-count', files(items.length));
  const lit = size ? Math.max(1, Math.round((size / total(found)) * selectionBlocks)) : 0;
  blocks(byId('big-blocks'), selectionBlocks, (index) => (index < lit ? 'junk' : 'off'));
  byId('big-review').hidden = false;
  byId('big-review').disabled = working || items.length === 0;
  byId('big-confirm').hidden = true;
  document.querySelectorAll('#grandes select, #big-search, #big-items input, #big-items button')
    .forEach((control) => { control.disabled = working; });
}

async function reveal(itemId) {
  try {
    await request('/api/map/reveal', { itemId });
    status('big-status', 'Pedido enviado ao Explorador.');
  } catch (error) {
    status('big-status', error.message, true);
  }
}

function fileRow(file) {
  const box = element('input', { type: 'checkbox', id: 'big-' + file.id });
  box.addEventListener('change', () => {
    if (box.checked) selected.add(file.id);
    else selected.delete(file.id);
    update();
  });
  const show = element('button', { type: 'button', className: 'button', textContent: 'Mostrar' });
  show.addEventListener('click', () => reveal(file.id));
  const date = new Date(file.since).toLocaleDateString('pt-BR');
  return element('li', {}, element('label', {}, box, element('div', {},
    element('span', { className: 'file-name', textContent: file.path }),
    element('span', { className: 'file-meta', textContent: bytes(file.bytes) + ' · sem alterações desde ' + date +
      (file.removable ? ' · disco removível, sem Lixeira: fica no lugar' : '') }))), show);
}

async function run(message, task) {
  working = true;
  update();
  status('big-status', message);
  try {
    status('big-status', await task());
  } catch (error) {
    status('big-status', error.message || 'Não foi possível concluir.', true);
  } finally {
    working = false;
    update();
  }
}

function clear() {
  found = [];
  selected.clear();
  byId('big-result').hidden = true;
}

/** Lists what the current map has for the chosen size and age. */
async function filter() {
  clear();
  const result = await request('/api/map/large', {
    scanId: scan.scanId,
    minimumBytes: Number(byId('big-size').value) * megabyte,
    minimumAgeDays: Number(byId('big-age').value),
  });
  found = result.files;
  text('big-total', bytes(result.totalBytes));
  let summary = result.totalFiles ? 'em ' + files(result.totalFiles) + '.' : 'Nada com esse tamanho e essa idade. Afrouxe os filtros.';
  if (result.totalFiles > found.length) summary += ' A lista mostra os ' + found.length + ' maiores.';
  text('big-summary', summary);
  byId('big-items').replaceChildren(...found.map(fileRow));
  byId('big-items').hidden = found.length === 0;
  byId('big-selection').hidden = found.length === 0;
  byId('big-result').hidden = false;
  const missing = missingParts(result.parts);
  const named = missing ? ' ' + missing + '.' : '';
  if (scan.cancelled) return 'Busca cancelada: o resultado é parcial e mostra só o que foi medido até ali.' + named;
  return result.partial ? 'Busca parcial: houve itens inacessíveis ou o limite foi atingido.' + named : 'Busca concluída. Nada foi marcado.';
}

const search = () => run(measuring(byId('big-root').value), async () => {
  scan = null;
  clear();
  byId('big-outcome').hidden = true;
  return withTerminal('big-status', 'PROCURANDO GRANDES', async () => {
    scan = await request('/api/map/scan', { rootId: byId('big-root').value });
    return filter();
  }, 'work', true);
});

const send = () => {
  const itemIds = [...selected];
  return run('Conferindo os arquivos e enviando para a Lixeira…', async () => {
    const result = await withTerminal('big-status', 'ENVIANDO À LIXEIRA',
      () => request('/api/map/removeLarge', { scanId: scan.scanId, itemIds }));
    scan = null;
    clear();
    text('big-outcome-text', files(result.moved.length) + ' (' + bytes(result.movedBytes) +
      ') enviados à Lixeira. O espaço só é liberado quando ela é esvaziada.' +
      (result.historySaved ? '' : ' O histórico não pôde ser gravado: para restaurar, use a Lixeira do Windows.'));
    byId('big-skipped').replaceChildren(...result.skipped.map((item) => element('li', {}, element('div', {},
      element('span', { className: 'file-name', textContent: item.name }),
      element('span', { className: 'file-meta', textContent: item.reason })))));
    byId('big-outcome').hidden = false;
    return 'Concluído.';
  });
};

function review() {
  const items = chosen();
  text('big-confirm-text', 'Enviar ' + files(items.length) + ' (' + bytes(total(items)) +
    ') para a Lixeira? São arquivos seus: confira os nomes. O que não couber na Lixeira fica no lugar.');
  byId('big-review').hidden = true;
  byId('big-confirm').hidden = false;
  byId('big-yes').focus();
}

export function setupLarge() {
  byId('big-search').addEventListener('click', search);
  // Changing a filter reuses the map already made.
  ['big-size', 'big-age'].forEach((id) => byId(id).addEventListener('change', () => {
    if (scan) run('Filtrando…', filter);
  }));
  byId('big-root').addEventListener('change', () => { scan = null; clear(); status('big-status', ''); });
  byId('big-review').addEventListener('click', review);
  byId('big-yes').addEventListener('click', send);
  byId('big-no').addEventListener('click', update);
}
