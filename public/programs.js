import { byId, bytes, element, request, status } from './api-client.js';
import { appIcon, loadIcons } from './app-icons.js';
import { openTerminal } from './terminal.js';

const pollEvery = 3000;
let timer = null;
let items = [];
let busy = false;
let asking = null;
let terminal = null;

function watch() {
  if (busy && !terminal) terminal = openTerminal('programs-status', 'DESINSTALANDO', 'programs');
  if (!busy && terminal) {
    terminal.close();
    terminal = null;
  }
}

const fold = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function actions(item) {
  if (!item.removable) return element('span', { className: 'file-meta', textContent: 'desinstalador não encontrado' });
  if (asking !== item.id) {
    const button = element('button', { type: 'button', className: 'button secondary', textContent: 'Desinstalar', disabled: busy });
    button.addEventListener('click', () => { asking = item.id; draw(); });
    return button;
  }
  const yes = element('button', { type: 'button', className: 'button primary confirm-uninstall', textContent: 'Sim, abrir desinstalador' });
  yes.addEventListener('click', () => send(item));
  const no = element('button', { type: 'button', className: 'button secondary', textContent: 'Voltar' });
  no.addEventListener('click', () => { asking = null; draw(); });
  const warning = item.shared ? 'Outros programas podem depender deste. ' : '';
  return element('div', { className: 'ask' }, element('span', { textContent: warning + 'Desinstalar não passa pela Lixeira.' }), yes, no);
}

function row(item) {
  const detail = [item.publisher, item.version, item.bytes ? bytes(item.bytes) : 'tamanho não informado']
    .filter(Boolean).join(' · ');
  return element('li', { className: 'package' }, appIcon(item.id), element('div', {},
    element('span', { className: 'file-name', textContent: item.name }),
    element('span', { className: 'file-meta', textContent: detail })), actions(item));
}

function draw() {
  const wanted = fold(byId('programs-search').value.trim());
  const shown = items.filter((item) => fold(item.name + ' ' + item.publisher).includes(wanted));
  byId('programs-items').replaceChildren(...shown.map(row));
  byId('programs-items').hidden = shown.length === 0;
}

function present(result) {
  const finished = busy && !result.busy;
  items = result.items;
  busy = result.busy;
  draw();
  byId('programs-search').hidden = false;
  const count = items.length + (items.length === 1 ? ' programa instalado.' : ' programas instalados.');
  status('programs-status', result.job ? result.job.message : count, result.job?.state === 'failed');
  if (finished && result.job?.state === 'done') status('programs-status', result.job.message + ' O que sobrar aparece em Restos depois de um tempo parado.');
  watch();
  clearTimeout(timer);
  if (busy) timer = setTimeout(loadPrograms, pollEvery);
}

export async function loadPrograms() {
  if (!items.length) status('programs-status', 'Lendo os programas instalados…');
  try {
    present(await request('/api/programs/list', {}));
    loadIcons('/api/programs/icons');
  } catch (error) {
    status('programs-status', error.message, true);
  }
}

async function send(item) {
  asking = null;
  try {
    await request('/api/programs/uninstall', { id: item.id });
    busy = true;
    await loadPrograms();
  } catch (error) {
    status('programs-status', error.message, true);
    draw();
  }
}

export function setupPrograms() {
  byId('programs-search').addEventListener('input', draw);
  byId('programs-refresh').addEventListener('click', loadPrograms);
}
