import { byId, bytes, element, files, request, status, text } from './api-client.js';
import { blocks } from './pixel.js';
import { withTerminal } from './terminal.js';

let scanId = null;
let groups = [];
let working = false;
const selected = new Set();

const chosen = () => groups.flatMap((group) => group.files.filter((file) => selected.has(file.id))
  .map(() => group.bytes));

function update() {
  const sizes = chosen();
  const size = sizes.reduce((total, value) => total + value, 0);
  text('copies-size', bytes(size));
  text('copies-count', files(sizes.length));
  const extra = groups.reduce((total, group) => total + group.bytes * (group.files.length + group.omittedFiles - 1), 0);
  const lit = size && extra ? Math.max(1, Math.round((size / extra) * 24)) : 0;
  blocks(byId('copies-blocks'), 24, (index) => (index < lit ? 'junk' : 'off'));
  byId('copies-review').hidden = false;
  byId('copies-review').disabled = working || sizes.length === 0;
  byId('copies-all').disabled = working;
  byId('copies-search').disabled = working;
  byId('copies-confirm').hidden = true;
  // The last unselected copy of a group is locked, so one always stays.
  for (const group of groups) {
    const free = group.files.filter((file) => !selected.has(file.id)).length + group.omittedFiles;
    for (const file of group.files) {
      const box = byId('copy-' + file.id);
      box.checked = selected.has(file.id);
      box.disabled = working || (!box.checked && free <= 1);
    }
  }
}

async function reveal(itemId) {
  try {
    await request('/api/map/reveal', { itemId });
    status('copies-status', 'Pedido enviado ao Explorador.');
  } catch (error) {
    status('copies-status', error.message, true);
  }
}

function fileRow(file) {
  const box = element('input', { type: 'checkbox', id: 'copy-' + file.id });
  box.addEventListener('change', () => {
    if (box.checked) selected.add(file.id);
    else selected.delete(file.id);
    update();
  });
  const show = element('button', { type: 'button', className: 'button', textContent: 'Mostrar no Explorador' });
  show.addEventListener('click', () => reveal(file.id));
  return element('li', {}, element('label', {}, box, element('span', { className: 'file-name', textContent: file.path })), show);
}

/** Marks every listed copy but one; an unlisted copy already counts as the one that stays. */
function markExtras(group) {
  group.files.forEach((file, index) => {
    if (index === 0 && group.omittedFiles === 0) selected.delete(file.id);
    else selected.add(file.id);
  });
}

function groupCard(group) {
  const extras = element('button', { type: 'button', className: 'button', textContent: 'Marcar excedentes' });
  extras.addEventListener('click', () => {
    markExtras(group);
    update();
  });
  const title = (group.files.length + group.omittedFiles) + ' cópias de ' + bytes(group.bytes);
  const card = element('li', { className: 'category' },
    element('div', { className: 'result-heading' }, element('strong', { textContent: title }), extras),
    element('ul', { className: 'file-list outcome' }, ...group.files.map(fileRow)));
  if (group.omittedFiles) card.append(element('p', { textContent: 'Mais ' + group.omittedFiles + ' cópias não aparecem.' }));
  return card;
}

async function run(message, task) {
  working = true;
  update();
  status('copies-status', message);
  try {
    status('copies-status', await task());
  } catch (error) {
    status('copies-status', error.message || 'Não foi possível concluir.', true);
  } finally {
    working = false;
    update();
  }
}

const search = () => run('Mapeando e comparando o conteúdo. Pode levar cerca de um minuto…', async () => {
  groups = [];
  selected.clear();
  byId('copies-result').hidden = true;
  byId('copies-outcome').hidden = true;
  const result = await withTerminal('copies-status', 'PROCURANDO CÓPIAS', async (terminal) => {
    const map = await request('/api/map/scan', { rootId: byId('copies-root').value });
    scanId = map.scanId;
    // Cancelled while still listing: comparing is not started.
    if (map.cancelled || terminal.cancelled) return null;
    return request('/api/map/duplicates', { scanId });
  }, 'work', true);
  if (!result) return 'Busca cancelada antes da comparação. Nada foi marcado.';
  groups = result.groups;
  text('copies-extra', bytes(result.extraBytes));
  text('copies-summary', groups.length ?
    'em cópias excedentes, em ' + groups.length + (groups.length === 1 ? ' grupo.' : ' grupos.') :
    'Nenhuma cópia confirmada a partir de ' + bytes(result.minimumBytes) + '.');
  byId('copies-groups').replaceChildren(...groups.map(groupCard));
  byId('copies-selection').hidden = groups.length === 0;
  byId('copies-result').hidden = false;
  if (result.cancelled) return 'Busca cancelada: o resultado é parcial. Os grupos mostrados foram conferidos por inteiro.';
  return result.partial ? 'Busca parcial: nem todos os arquivos foram comparados.' : 'Busca concluída. Nada foi marcado.';
});

const send = () => {
  const itemIds = [...selected];
  return run('Conferindo o conteúdo de novo e enviando para a Lixeira…', async () => {
    const result = await withTerminal('copies-status', 'ENVIANDO À LIXEIRA', () => request('/api/map/remove', { scanId, itemIds }));
    groups = [];
    selected.clear();
    byId('copies-result').hidden = true;
    text('copies-outcome-text', files(result.moved.length) + ' (' + bytes(result.movedBytes) +
      ') enviados à Lixeira. O espaço só é liberado quando ela é esvaziada.' +
      (result.historySaved ? '' : ' O histórico não pôde ser gravado: para restaurar, use a Lixeira do Windows.'));
    byId('copies-skipped').replaceChildren(...result.skipped.map((item) => element('li', {}, element('div', {},
      element('span', { className: 'file-name', textContent: item.name }),
      element('span', { className: 'file-meta', textContent: item.reason })))));
    byId('copies-outcome').hidden = false;
    return 'Concluído.';
  });
};

export function setupCopies() {
  byId('copies-search').addEventListener('click', search);
  byId('copies-review').addEventListener('click', () => {
    const sizes = chosen();
    text('copies-confirm-text', 'Enviar ' + files(sizes.length) + ' (' + bytes(sizes.reduce((total, size) => total + size, 0)) +
      ') para a Lixeira? Ao menos uma cópia idêntica de cada grupo fica no lugar.');
    byId('copies-review').hidden = true;
    byId('copies-confirm').hidden = false;
    byId('copies-yes').focus();
  });
  byId('copies-yes').addEventListener('click', send);
  byId('copies-no').addEventListener('click', update);
  byId('copies-all').addEventListener('click', () => {
    groups.forEach(markExtras);
    update();
  });
}
