import { byId, element, request, status } from './api-client.js';

function row(item) {
  const box = element('input', { type: 'checkbox', checked: item.enabled, disabled: !item.canToggle });
  box.setAttribute('role', 'switch');
  box.addEventListener('change', async () => {
    box.disabled = true;
    if (item.admin) status('startup-status', 'Aceite o pedido de administrador do Windows…');
    try {
      await request('/api/startup/toggle', { id: item.id, enabled: box.checked });
      await load(item.name + (box.checked ? ' ligado' : ' desligado') + '. Vale na próxima vez que você entrar no Windows.');
    } catch (error) {
      // The change may have happened: the list is read again before the message.
      await load(error.message, true);
    }
  });
  let state = item.enabled ? 'Liga junto com o Windows' : 'Desligado';
  if (item.admin) state += ' · todos os usuários' + (item.canToggle ? ': pede administrador' : ', não pode ser mudado');
  return element('li', {}, element('label', {}, box, element('div', {},
    element('span', { className: 'file-name', textContent: item.name }),
    element('span', { className: 'file-meta', textContent: item.program })),
  element('span', { className: 'file-meta', textContent: state })));
}

async function load(message, isError = false) {
  byId('startup-refresh').disabled = true;
  status('startup-status', 'Lendo a inicialização do Windows…');
  try {
    const { items } = await request('/api/startup/list', {});
    byId('startup-items').replaceChildren(...items.map(row));
    byId('startup-items').hidden = false;
    const active = items.filter((item) => item.enabled).length;
    status('startup-status', message || items.length + (items.length === 1 ? ' item, ' : ' itens, ') +
      active + (active === 1 ? ' ligado.' : ' ligados.'), isError);
  } catch (error) {
    status('startup-status', error.message || 'Leitura indisponível.', true);
  } finally {
    byId('startup-refresh').disabled = false;
  }
}

/** The list is read the first time the screen opens. */
export function openStartup() {
  if (!byId('startup-items').childElementCount && !byId('startup-refresh').disabled) load();
}

export function setupStartup() {
  byId('startup-refresh').addEventListener('click', () => load());
}
