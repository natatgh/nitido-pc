import { byId, bytes, element, files, missingParts, request, status, text } from './api-client.js';
import { pixelText, ring } from './pixel.js';
import { withTerminal } from './terminal.js';

const ticks = 96;

let view = null;

function button(label, action) {
  const node = element('button', { type: 'button', className: 'button', textContent: label });
  node.addEventListener('click', action);
  return node;
}

/** One request at a time; every control of the screen is locked while it runs. */
async function work(message, task) {
  const controls = () => document.querySelectorAll('#mapa button:not([data-keep]), #mapa select');
  controls().forEach((control) => { control.disabled = true; });
  status('map-status', message);
  try {
    status('map-status', await task() || '');
  } catch (error) {
    status('map-status', error.message || 'Não foi possível concluir.', true);
  } finally {
    controls().forEach((control) => { control.disabled = false; });
  }
}

const reveal = (itemId) => work('Abrindo o Explorador…', async () => {
  await request('/api/map/reveal', { itemId });
  return 'Pedido enviado ao Explorador.';
});

const enter = (nodeId) => work('Abrindo pasta…', async () => {
  present(await request('/api/map/view', { nodeId }));
});

function row(name, detail, share, ...actions) {
  const info = element('div', {},
    element('span', { className: 'file-name', textContent: name }),
    element('span', { className: 'file-meta', textContent: detail }));
  if (share !== null) info.append(element('progress', { className: 'share', max: 100, value: share, ariaHidden: 'true' }));
  return element('li', {}, info, ...actions);
}

/** Each folder takes a share of the dial; what is left is files of this level and small folders. */
function drawRing() {
  const owners = [];
  let counted = 0;
  view.folders.forEach((folder, position) => {
    counted += folder.bytes;
    const upTo = view.bytes ? Math.round((counted / view.bytes) * ticks) : 0;
    while (owners.length < Math.min(upTo, ticks)) owners.push(position);
  });
  ring(byId('map-ring'), ticks, (index) => (index < owners.length ? 'slice-' + (owners[index] % 4) : 'off'));
  byId('map-ring').querySelectorAll('rect').forEach((tick, index) => {
    const folder = view.folders[owners[index]];
    if (!folder) return;
    tick.addEventListener('click', () => enter(folder.id));
    const hint = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    hint.textContent = folder.name + ' · ' + bytes(folder.bytes);
    tick.append(hint);
  });
  const [number, unit = ''] = bytes(view.bytes).split(/\s/);
  pixelText(byId('map-core'), number, { led: true });
  text('map-unit', unit);
}

function present(next) {
  view = next;
  const share = (value) => (view.bytes ? Math.round((value / view.bytes) * 100) : 0);
  text('map-path', view.path || view.name);
  text('map-total', bytes(view.bytes) + ' em ' + files(view.files));
  byId('map-up').hidden = view.parentId === null;
  byId('map-folders').replaceChildren(...view.folders.map((folder) => row(folder.name,
    bytes(folder.bytes) + ' · ' + files(folder.files) + ' · ' + share(folder.bytes) + '%', share(folder.bytes),
    button('Entrar', () => enter(folder.id)), button('Mostrar no Explorador', () => reveal(folder.id)))));
  byId('map-folders-wrap').hidden = view.folders.length === 0;
  text('map-more', view.otherFolders ? 'Mais ' + view.otherFolders + ' pastas menores não aparecem.' : '');
  byId('map-files').replaceChildren(...view.largestFiles.map((file) => row(file.name, bytes(file.bytes), null,
    button('Mostrar no Explorador', () => reveal(file.id)))));
  byId('map-files-wrap').hidden = view.largestFiles.length === 0;
  byId('map-result').hidden = false;
  drawRing();
}

/** How long to expect, by what was chosen. */
export const measuring = (rootId) => (rootId === 'all' ? 'Medindo um disco por vez. Até quatro minutos no total…' :
  'Medindo pastas. Até meio minuto, ou um minuto e meio em um disco inteiro…');

const scan = () => work(measuring(byId('map-root').value), async () => {
  byId('map-result').hidden = true;
  present(await withTerminal('map-status', 'MAPEANDO', () => request('/api/map/scan', { rootId: byId('map-root').value }), 'work', true));
  let message = view.partial ? 'Mapa parcial: houve itens inacessíveis ou o limite foi atingido.' : 'Mapa concluído.';
  if (view.cancelled) message = 'Mapa cancelado: o resultado é parcial e mostra só o que foi medido até ali.';
  if (missingParts(view.parts)) message += ' ' + missingParts(view.parts) + '.';
  if (view.links) message += ' Links ignorados: ' + view.links + '.';
  return message;
});

export function setupDiskMap() {
  byId('map-root').addEventListener('change', () => {
    view = null;
    byId('map-result').hidden = true;
    status('map-status', '');
  });
  byId('map-scan').addEventListener('click', scan);
  byId('map-up').addEventListener('click', () => enter(view.parentId));
}
