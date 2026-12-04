import { byId, element, request, status } from './api-client.js';
import { openTerminal } from './terminal.js';

const pollEvery = 3000;
let timer = null;
let terminal = null;

function watch(busy) {
  if (busy && !terminal) terminal = openTerminal('tools-status', 'MANUTENÇÃO', 'tools');
  if (!busy && terminal) {
    terminal.close();
    terminal = null;
  }
}

const labels = { idle: '', running: 'Em andamento', done: 'Concluído', failed: 'Não deu certo', cancelled: 'Cancelado' };

function detail(item) {
  if (item.state !== 'running') return item.message;
  const minutes = Math.floor((Date.now() - Date.parse(item.startedAt)) / 60000);
  return (item.admin ? 'Aceite o pedido de administrador do Windows. ' : '') +
    (minutes ? 'Rodando há ' + minutes + ' min.' : 'Rodando…') + ' Você pode usar as outras telas.';
}

function card(item, busy) {
  const run = element('button', { type: 'button', className: 'button primary run', textContent: item.admin ? 'Rodar como administrador' : 'Rodar', disabled: busy });
  run.addEventListener('click', async () => {
    run.disabled = true;
    try {
      await request('/api/tools/start', { id: item.id });
      await loadTools();
    } catch (error) {
      await loadTools(error.message);
    }
  });
  const node = element('li', { className: 'category tool ' + item.state },
    element('div', { className: 'result-heading' }, element('h2', { textContent: item.label }),
      element('span', { className: 'badge-state', textContent: labels[item.state] })),
    element('p', { textContent: item.purpose }),
    element('p', { className: 'file-meta', textContent: item.expect }),
    element('div', { className: 'controls' }, run));
  if (item.state !== 'idle') node.append(element('p', { className: 'outcome-note', textContent: detail(item) }));
  return node;
}

export async function loadTools(problem) {
  clearTimeout(timer);
  try {
    const { items, busy } = await request('/api/tools/list', {});
    byId('tool-items').replaceChildren(...items.map((item) => card(item, busy)));
    status('tools-status', problem || '', Boolean(problem));
    watch(busy);
    // Keeps asking only while something runs.
    if (busy) timer = setTimeout(loadTools, pollEvery);
  } catch (error) {
    status('tools-status', error.message || 'Ferramentas indisponíveis.', true);
  }
}
