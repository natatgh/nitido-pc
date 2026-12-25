import { byId, element, request, status } from './api-client.js';

function stateLabel({ state, canUndo }) {
  if (state === 'on') return canUndo ? 'Aplicado pelo app' : 'Já está assim no seu Windows';
  if (state !== 'partial') return 'Não aplicado';
  // Some Windows defaults already match one of the values: nothing was applied by the app.
  return canUndo ? 'Aplicado em parte' : 'Não aplicado · parte já está assim';
}

const line = (title, content) => element('p', {}, element('b', { textContent: title + ': ' }), content);

function button(label, className, action) {
  const node = element('button', { type: 'button', className: 'button ' + className, textContent: label });
  node.addEventListener('click', action);
  return node;
}

async function send(action, tweak, message) {
  document.querySelectorAll('#tweak-items button').forEach((node) => { node.disabled = true; });
  status('tweaks-status', 'Mudando o ajuste…');
  try {
    const result = await request('/api/tweaks/' + action, { id: tweak.id });
    await loadTweaks(message(result));
  } catch (error) {
    await loadTweaks(error.message, true);
  }
}

function actions(tweak) {
  const row = element('div', { className: 'controls' });
  const confirm = element('div', { className: 'confirm', hidden: true });
  if (tweak.state !== 'on') {
    row.append(button('Aplicar', 'primary apply', () => { confirm.hidden = false; row.hidden = true; }));
    confirm.append(
      element('p', { textContent: 'Aplicar "' + tweak.label + '"? ' + tweak.caution + ' O valor atual fica guardado para desfazer.' }),
      button('Sim, aplicar', 'primary yes', () => send('apply', tweak, () => 'Aplicado: ' + tweak.label + '. ' + tweak.applies)),
      button('Voltar', 'secondary', () => { confirm.hidden = true; row.hidden = false; }),
    );
  }
  if (tweak.canUndo) {
    row.append(button('Desfazer', 'secondary undo', () => send('undo', tweak, (result) => 'Desfeito: ' + tweak.label + '. ' +
      (result.kept ? 'O que foi mudado fora do app ficou como está. Antes do app era: ' + result.originals.join('; ') + '. ' :
        'Voltou ao valor guardado. ') + tweak.applies)));
  }
  return [row, confirm];
}

function card(tweak) {
  const changes = element('ul', { className: 'file-list' }, ...tweak.changes.map((change) => element('li', {},
    element('span', { className: 'file-name', textContent: change.place }),
    element('span', { className: 'file-meta', textContent: 'agora: ' + change.current + ' · o ajuste usa: ' + change.target }))));
  return element('li', { className: 'category tweak ' + tweak.state },
    element('div', { className: 'result-heading' }, element('h2', { textContent: tweak.label }),
      element('span', { className: 'badge-state', textContent: stateLabel(tweak) })),
    element('p', { textContent: tweak.purpose }),
    element('p', { className: 'file-meta', textContent: tweak.caution }),
    element('details', {}, element('summary', { textContent: 'O que muda no Windows' }),
      line('O que esperar', tweak.expect), line('Quando vale', tweak.applies), changes),
    ...actions(tweak));
}

export async function loadTweaks(message, isError = false) {
  status('tweaks-status', message || 'Lendo os ajustes…', isError);
  try {
    const { items, warning } = await request('/api/tweaks/list', {});
    byId('tweak-items').replaceChildren(...items.map(card));
    status('tweaks-status', warning || message || '', Boolean(warning) || isError);
  } catch (error) {
    status('tweaks-status', error.message || 'Ajustes indisponíveis.', true);
  }
}

export function setupTweaks() {
  byId('tweaks-refresh').addEventListener('click', () => loadTweaks());
}
