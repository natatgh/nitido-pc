/** Mapa and Cópias with the made-up files. */
import { pixelText, ring } from '../pixel.js';
import { folders, groups } from './data.js';
import { count, h, megas, tween, wait } from './kit.js';

const whole = folders.reduce((sum, folder) => sum + folder.size, 0);
const ticks = 120;

/** Which slice of the ring a tick belongs to, following the sizes. */
function slice(sizes, index) {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let end = 0;
  const at = sizes.findIndex((size) => {
    end += (size / total) * ticks;
    return index < end;
  });
  return 'slice-' + Math.max(0, at) % 4;
}

export async function mapScan(app) {
  const alive = app.run();
  app.set('map', { phase: 'scanning', progress: 0, folder: null });
  await tween(1500, (progress) => alive() && app.quiet('map', { progress }));
  if (alive()) app.set('map', { phase: 'ready', progress: 1 });
}

export function diskMap(app) {
  const { map } = app.get();
  const inside = folders.find((folder) => folder.name === map.folder);
  const entries = inside ? inside.files.map(([name, size]) => ({ name, size })) : folders;
  const total = inside ? inside.size : whole;
  const sizes = entries.map((entry) => entry.size);
  const kind = (progress) => (index) => (index < progress * ticks ? slice(sizes, index) : 'off');

  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  circle.setAttribute('class', 'sim-ring');
  circle.setAttribute('aria-hidden', 'true');
  ring(circle, ticks, kind(map.progress));
  const value = h('strong');
  pixelText(value, String(Math.round(total * map.progress)), { led: true });
  const bars = entries.map((entry) => h('i', { style: 'transform:scaleX(' + (entry.size / total) * map.progress + ')' }));
  app.paint((state) => {
    ring(circle, ticks, kind(state.map.progress));
    pixelText(value, String(Math.round(total * state.map.progress)), { led: true });
    bars.forEach((bar, index) => { bar.style.transform = 'scaleX(' + (entries[index].size / total) * state.map.progress + ')'; });
  });

  const rows = entries.map((entry, index) => h('li', {},
    h('div', {}, h('strong', { textContent: entry.name }),
      h('span', { className: 'sim-meta', textContent: megas(entry.size) + ' · ' + Math.round((entry.size / total) * 100) + '%' }),
      h('span', { className: 'sim-bar' }, bars[index])),
    inside ? null : app.button('Entrar', () => app.set('map', { folder: entry.name }), { className: 'sim-button', label: 'Entrar em ' + entry.name })));

  return [app.title('Mapa de disco', 'Veja quais pastas ocupam mais. Aqui nada é movido nem apagado.'),
    h('div', { className: 'sim-panel sim-lens' },
      h('div', { className: 'sim-row sim-wide' },
        h('div', {}, h('strong', { textContent: inside ? 'Demonstração \\ ' + inside.name : 'Demonstração' }),
          h('p', { className: 'sim-meta', textContent: map.phase === 'ready' ? megas(total) + ' em ' + count(inside ? inside.files.length : 8, 'arquivo', 'arquivos') : 'Mapeando…' })),
        inside ? app.button('Voltar um nível', () => app.set('map', { folder: null }), { className: 'sim-button', focus: true })
          : app.button('Mapear de novo', () => mapScan(app), { className: 'sim-button', disabled: map.phase !== 'ready' })),
      h('div', { className: 'sim-orbit' }, circle, h('div', { className: 'sim-core' }, value, h('span', { textContent: 'MB' }))),
      h('ul', { className: 'sim-folders' }, ...rows))];
}

export async function copySearch(app) {
  const alive = app.run();
  app.set('copies', { phase: 'scanning', progress: 0, marked: [] });
  await tween(1500, (progress) => alive() && app.quiet('copies', { progress }));
  if (alive()) app.set('copies', { phase: 'found', progress: 1 });
}

async function remove(app) {
  const alive = app.run();
  app.set('copies', { phase: 'moving' });
  await wait(1200);
  if (!alive()) return;
  app.set('copies', { phase: 'done' });
  app.say('Cópias enviadas à Lixeira.');
}

const markedSize = (marked) => groups.reduce((sum, group) => sum + group.files.filter((file) => marked.includes(file)).length * group.size, 0);

function group(app, entry) {
  const { copies } = app.get();
  const taken = entry.files.filter((file) => copies.marked.includes(file)).length;
  return h('li', { className: 'sim-category' },
    h('strong', { textContent: entry.files.length + ' cópias de ' + megas(entry.size) }),
    h('ul', { className: 'sim-files' }, ...entry.files.map((file) => {
      const marked = copies.marked.includes(file);
      const last = !marked && taken === entry.files.length - 1;
      return h('li', {}, app.check(file, marked, () => app.set('copies', {
        phase: 'found', marked: marked ? copies.marked.filter((other) => other !== file) : [...copies.marked, file],
      }), { disabled: last }), last ? h('span', { className: 'sim-keep', textContent: 'fica' }) : null);
    })));
}

export function duplicates(app) {
  const { copies } = app.get();
  const title = app.title('Cópias', 'Arquivos idênticos, conferidos pelo conteúdo inteiro. Sempre fica ao menos um de cada.');
  if (copies.phase === 'idle' || copies.phase === 'scanning' || copies.phase === 'moving') {
    const fill = h('i', { style: 'transform:scaleX(' + copies.progress + ')' });
    app.paint((state) => { fill.style.transform = 'scaleX(' + state.copies.progress + ')'; });
    return [title, h('div', { className: 'sim-panel sim-wait' },
      h('p', { textContent: copies.phase === 'moving' ? 'Conferindo o conteúdo de novo e enviando para a Lixeira…' : 'Comparando o conteúdo dos arquivos…' }),
      h('span', { className: 'sim-bar' }, fill))];
  }
  if (copies.phase === 'done') {
    return [title, h('div', { className: 'sim-panel sim-wait' },
      h('p', { className: 'sim-total', textContent: megas(markedSize(copies.marked)) }),
      h('p', { textContent: count(copies.marked.length, 'cópia enviada', 'cópias enviadas') + ' à Lixeira. O espaço só é liberado quando ela é esvaziada.' }),
      app.button('Procurar de novo', () => copySearch(app), { className: 'sim-button', focus: true }))];
  }
  const size = markedSize(copies.marked);
  const all = groups.flatMap((entry) => entry.files.slice(1));
  const dock = copies.phase === 'confirm'
    ? [h('p', { className: 'sim-question', textContent: 'Enviar ' + count(copies.marked.length, 'arquivo', 'arquivos') + ' (' + megas(size) + ') para a Lixeira? Ao menos uma cópia idêntica de cada grupo fica no lugar.' }),
      app.button('Enviar para a Lixeira', () => remove(app), { className: 'sim-button primary', focus: true }),
      app.button('Voltar', () => app.set('copies', { phase: 'found' }), { className: 'sim-button' })]
    : [app.button('Marcar todos os excedentes', () => app.set('copies', { marked: all }), { className: 'sim-button' }),
      app.pixelButton('Remover', () => app.set('copies', { phase: 'confirm' }), { disabled: !copies.marked.length })];
  return [title, h('div', { className: 'sim-split' },
    h('ul', { className: 'sim-categories' }, ...groups.map((entry) => group(app, entry))),
    h('div', { className: 'sim-panel sim-pilot' },
      h('p', { className: 'sim-eyebrow', textContent: 'Selecionado' }),
      h('p', { className: 'sim-total', textContent: megas(size) }),
      h('p', { className: 'sim-meta', textContent: count(copies.marked.length, 'arquivo', 'arquivos') + '. Uma cópia sempre fica.' }),
      ...dock))];
}
