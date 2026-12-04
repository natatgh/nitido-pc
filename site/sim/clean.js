/** Início and Limpeza: scan, review, confirm, result and restore, as in the app. */
import { blocks, mascot, pixelText, sprite } from '../pixel.js';
import { areas, busy, disk } from './data.js';
import { count, h, megas, tween, wait } from './kit.js';

const chosen = (clean) => areas.filter((area) => clean.marked.includes(area.id));

export function selection(clean) {
  const list = chosen(clean);
  const size = list.reduce((sum, area) => sum + area.total, 0);
  const files = list.reduce((sum, area) => sum + area.files, 0);
  const kept = clean.marked.includes(busy.area) ? 1 : 0;
  return { size, files, kept, moved: size - kept * busy.size, movedFiles: files - kept };
}

export async function scan(app) {
  const alive = app.run();
  app.set('clean', { phase: 'scanning', progress: 0 });
  await tween(1600, (progress) => alive() && app.quiet('clean', { progress }));
  if (alive()) app.set('clean', { phase: 'found', progress: 1 });
}

async function move(app) {
  const alive = app.run();
  const { movedFiles } = selection(app.get().clean);
  app.set('clean', { phase: 'moving', progress: 0 });
  await tween(1800, (progress) => alive() && app.quiet('clean', { progress }));
  await wait(200);
  if (!alive()) return;
  app.set('clean', { phase: 'done', progress: 1 });
  app.say(count(movedFiles, 'arquivo enviado', 'arquivos enviados') + ' à Lixeira.');
}

async function restore(app) {
  const alive = app.run();
  app.set('clean', { phase: 'restoring', progress: 0 });
  await tween(1100, (progress) => alive() && app.quiet('clean', { progress }));
  if (!alive()) return;
  app.set('clean', { phase: 'restored', progress: 1 });
  app.say('Arquivos restaurados no local original.');
}

function strip(count_, kindAt, className) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('class', 'sim-strip ' + (className || ''));
  node.setAttribute('aria-hidden', 'true');
  blocks(node, count_, kindAt);
  return node;
}

function log(title, lines, progress) {
  const list = h('ul');
  const paint = (part) => {
    const shown = Math.max(1, Math.ceil(lines.length * part));
    if (list.childElementCount !== shown) list.replaceChildren(...lines.slice(0, shown).map((line) => h('li', { textContent: line })));
  };
  paint(progress);
  return { node: h('div', { className: 'sim-log' }, h('p', { textContent: 'NT-01 · ' + title }), list), paint };
}

const scanLines = ['Temporários do usuário: lendo a pasta', '14 arquivos parados há 7 dias ou mais', 'Cache de shaders DirectX: lendo a pasta',
  '9 arquivos parados há 7 dias ou mais', 'Nada foi movido'];
const moveLines = ['Conferindo cada arquivo de novo', 'Lote 1: enviando à Lixeira', 'instalacao-09.tmp em uso: fica no lugar',
  'Lote 2: enviando à Lixeira', 'Gravando o histórico'];

function number(value) {
  const node = h('strong', { className: 'sim-digits' });
  pixelText(node, String(Math.round(value)), { led: true });
  return node;
}

function readout(app) {
  const { clean } = app.get();
  if (clean.phase === 'moving' || clean.phase === 'restoring') {
    const moving = clean.phase === 'moving';
    const terminal = log(moving ? 'ENVIANDO À LIXEIRA' : 'RESTAURANDO',
      moving ? moveLines : ['Conferindo o registro da Lixeira', 'Devolvendo ao local original'], clean.progress);
    const bar = strip(30, (index) => (index < clean.progress * 30 ? 'junk' : 'off'));
    app.paint((state) => {
      terminal.paint(state.clean.progress);
      blocks(bar, 30, (index) => (index < state.clean.progress * 30 ? 'junk' : 'off'));
    });
    return h('div', { className: 'sim-panel sim-screen' }, h('p', { className: 'sim-eyebrow', textContent: moving ? 'Enviando' : 'Restaurando' }), bar, terminal.node);
  }
  if (clean.phase === 'done') return result(app);
  const scanning = clean.phase === 'scanning' || clean.phase === 'idle';
  const total = selection({ marked: areas.map((area) => area.id) }).size;
  const shown = scanning ? total * clean.progress : total;
  const value = number(shown);
  const bar = strip(30, (index) => (index < clean.progress * 30 ? 'junk' : 'off'));
  const terminal = scanning ? log('VARRENDO', scanLines, clean.progress) : null;
  if (scanning) {
    app.paint((state) => {
      pixelText(value, String(Math.round(total * state.clean.progress)), { led: true });
      blocks(bar, 30, (index) => (index < state.clean.progress * 30 ? 'junk' : 'off'));
      terminal.paint(state.clean.progress);
    });
  }
  return h('div', { className: 'sim-panel sim-screen' },
    h('p', { className: 'sim-eyebrow', textContent: 'Canal 00 · para revisar' }),
    h('div', { className: 'sim-readout' }, value, h('span', { textContent: 'MB' })),
    h('p', { textContent: scanning ? 'Procurando arquivos que podem ser revisados…' : '23 arquivos sem alterações há pelo menos 7 dias. Estimativa.' }),
    bar,
    terminal ? terminal.node : h('ul', { className: 'sim-tiles' },
      ...areas.map((area) => h('li', {}, area.label, h('strong', { textContent: megas(area.total) })))));
}

function result(app) {
  const { clean } = app.get();
  const total = selection(clean);
  const measure = (name, value) => h('div', {}, h('dt', { textContent: name }), h('dd', { textContent: value }));
  return h('div', { className: 'sim-panel sim-screen' },
    h('p', { className: 'sim-eyebrow', textContent: 'Resultado da limpeza' }),
    h('dl', { className: 'sim-measures' },
      measure('Movido para a Lixeira', megas(total.moved) + ' · ' + count(total.movedFiles, 'arquivo', 'arquivos')),
      measure('Espaço recuperado agora', 'Nenhum ainda: está na Lixeira'),
      measure('Disco livre antes', disk.free + ' GB'),
      measure('Disco livre depois', disk.free + ' GB')),
    total.kept ? h('p', { className: 'sim-notice', textContent: 'Ficou no lugar: ' + busy.name + ' (' + megas(busy.size) + '). Arquivo em uso por outro programa.' }) : null,
    app.button('Restaurar tudo desta limpeza', () => restore(app), { className: 'sim-button primary', point: 'restore' }));
}

/** The question before anything moves, with the same words the app uses. */
function actions(app) {
  const { clean } = app.get();
  const total = selection(clean);
  if (clean.phase === 'confirm') {
    return [h('p', { className: 'sim-question', textContent: 'Enviar ' + count(total.files, 'arquivo', 'arquivos') + ' (' + megas(total.size) +
        ') para a Lixeira do Windows? Você poderá restaurar em seguida.' }),
      app.button('Enviar para a Lixeira', () => move(app), { className: 'sim-button primary', point: 'yes', focus: true }),
      app.button('Voltar', () => app.set('clean', { phase: 'found' }), { className: 'sim-button' })];
  }
  const ready = clean.phase === 'found' && total.files > 0;
  const again = clean.phase === 'done' || clean.phase === 'restored';
  return [again ? app.button('Varrer de novo', () => scan(app), { className: 'sim-button', focus: true })
    : app.pixelButton('Limpar', () => app.set('clean', { phase: 'confirm' }), { disabled: !ready, point: 'clean' })];
}

const lines = {
  idle: ['pronto', 'Oi! Vou procurar as sobras.'], scanning: ['procurando', 'Vasculhando as pastas… um instante.'],
  found: ['achou', 'Achei coisa! Já marquei. É só apertar LIMPAR.'], confirm: ['achou', 'Confira antes de mandar.'],
  moving: ['procurando', 'Conferindo e enviando…'], done: ['limpo', 'Rodada feita! O espaço só volta quando a Lixeira for esvaziada.'],
  restoring: ['procurando', 'Trazendo de volta…'], restored: ['pronto', 'Voltou tudo para o lugar.'],
};

function pilot(app) {
  const { clean } = app.get();
  const [mood, line] = lines[clean.phase];
  const total = selection(clean);
  return h('div', { className: 'sim-panel sim-pilot' },
    h('p', { className: 'sim-bubble', textContent: line }),
    sprite(mascot(mood), 'sim-mascot ' + mood),
    ['found', 'confirm'].includes(clean.phase) ? h('p', { className: 'sim-selected', textContent: 'Selecionado: ' + megas(total.size) + ' · ' + count(total.files, 'arquivo', 'arquivos') }) : null,
    ...actions(app));
}

export function home(app) {
  const { clean } = app.get();
  const step = { idle: 0, scanning: 0, found: 1, confirm: 1, restored: 1, moving: 2, restoring: 2, done: 3 }[clean.phase];
  const quest = ['Varrer', 'Revisar', 'Enviar à Lixeira'].map((label, index) =>
    h('li', { className: index < step ? 'done' : index === step ? 'now' : '', textContent: label }));
  const found = !['idle', 'scanning'].includes(clean.phase);
  return [h('ol', { className: 'sim-quest' }, ...quest),
    h('div', { className: 'sim-split' }, readout(app), pilot(app)),
    h('div', { className: 'sim-panel' },
      h('p', { className: 'sim-eyebrow', textContent: 'Disco do perfil' }),
      h('p', { textContent: disk.free + ' GB livres de ' + disk.total + ' GB' }),
      strip(40, (index) => (index < 23 ? 'used' : index === 23 && found && clean.phase !== 'done' ? 'junk' : 'off'), 'tall'),
      h('p', { className: 'sim-meta', textContent: clean.phase === 'done' ? 'O disco não mudou: a Lixeira ainda ocupa o espaço.'
        : found ? 'Projeção: ' + disk.projected + ' GB livres se você limpar e esvaziar a Lixeira.' : 'A projeção aparece depois da varredura.' }))];
}

function category(app, area) {
  const { clean } = app.get();
  const marked = clean.marked.includes(area.id);
  const open = clean.open === area.id;
  const check = app.check(area.label, marked, () => app.set('clean', {
    phase: 'found', marked: marked ? clean.marked.filter((id) => id !== area.id) : [...clean.marked, area.id],
  }));
  return h('li', { className: marked ? 'sim-category marked' : 'sim-category' },
    h('div', { className: 'sim-row' }, check, h('strong', { textContent: megas(area.total) })),
    h('p', { className: 'sim-meta', textContent: count(area.files, 'arquivo', 'arquivos') }),
    app.button(open ? 'Esconder arquivos' : 'Revisar arquivos', () => app.set('clean', { open: open ? null : area.id }), { className: 'sim-link', expanded: open }),
    open ? h('ul', { className: 'sim-files' }, ...area.samples.map(([name, size]) => h('li', {}, h('span', { textContent: name }), h('span', { textContent: megas(size) }))),
      h('li', { className: 'sim-meta', textContent: 'e mais ' + (area.files - area.samples.length) + ' arquivos' })) : null);
}

export function cleanup(app) {
  const { clean } = app.get();
  const title = app.title('Limpeza', 'Já vem marcado. Desmarque o que quiser manter e aperte Limpar.');
  if (!['found', 'confirm', 'restored'].includes(clean.phase)) return [title, h('div', { className: 'sim-split' }, readout(app), pilot(app))];
  const total = selection(clean);
  return [title, h('div', { className: 'sim-split' },
    h('ul', { className: 'sim-categories' }, ...areas.map((area) => category(app, area))),
    h('div', { className: 'sim-panel sim-pilot' },
      h('p', { className: 'sim-eyebrow', textContent: 'Selecionado' }),
      h('p', { className: 'sim-total', textContent: megas(total.size) }),
      h('p', { className: 'sim-meta', textContent: count(total.files, 'arquivo', 'arquivos') + '. Destino: Lixeira.' }),
      ...actions(app)))];
}
