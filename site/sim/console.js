/** The console of the app, simulated in the page: shell, channels, state and the guided tour. */
import { icons, mascot, pixelText, sprite } from '../pixel.js';
import { cleanup, home, scan } from './clean.js';
import { copySearch, diskMap, duplicates, mapScan } from './explore.js';
import { areas, channels, playable } from './data.js';
import { h, wait } from './kit.js';

const views = { inicio: home, limpeza: cleanup, mapa: diskMap, copias: duplicates };

const fresh = () => ({
  clean: { phase: 'idle', progress: 0, marked: areas.map((area) => area.id), open: null },
  map: { phase: 'idle', progress: 0, folder: null },
  copies: { phase: 'idle', progress: 0, marked: [] },
});

/** What each channel does by itself when first opened: only reading, like the app. */
const starters = {
  inicio: ['clean', scan], limpeza: ['clean', scan], mapa: ['map', mapScan], copias: ['copies', copySearch],
};

export function createConsole(host, { interactive = true, onChannel = () => {} } = {}) {
  let state = fresh();
  let channel = 'inicio';
  let generation = 0;
  let tour = 0;
  let painters = [];
  let wantsFocus = false;

  const content = h('div', { className: 'sim-main' });
  const announce = h('p', { className: 'sr', role: 'status' });
  const menu = h('div', { className: 'sim-menu' });
  const shell = h('div', { className: interactive ? 'sim' : 'sim sim-static' },
    h('p', { className: 'sim-plate', 'aria-hidden': 'true' }, h('span', { textContent: 'Nítido PC · NT-01 · Console de limpeza' }), h('span', { textContent: 'Simulação' })),
    h('div', { className: 'sim-shell' }, menu, content), interactive ? announce : null);

  const control = (children, onPress, { className, disabled, point, focus, expanded, label } = {}) => {
    if (!interactive) return h('span', { className: className + (disabled ? ' off' : ''), 'data-point': point }, ...children);
    return h('button', {
      type: 'button', className, disabled, 'data-point': point, 'data-focus': focus, 'aria-label': label,
      'aria-expanded': expanded === undefined ? undefined : String(expanded),
      on: { click: (event) => { wantsFocus = event.isTrusted; onPress(); } },
    }, ...children);
  };

  const app = {
    get: () => state,
    set(slice, patch) {
      state = { ...state, [slice]: { ...state[slice], ...patch } };
      render();
    },
    /** Progress of something running: repaints in place instead of rebuilding the screen. */
    quiet(slice, patch) {
      state = { ...state, [slice]: { ...state[slice], ...patch } };
      painters.forEach((paint) => paint(state));
    },
    paint: (painter) => painters.push(painter),
    run: () => {
      const started = generation;
      return () => started === generation;
    },
    say: (text) => { announce.textContent = text; },
    button: (text, onPress, options) => control([text], onPress, options),
    pixelButton(text, onPress, options = {}) {
      const label = h('span');
      pixelText(label, text);
      return control([label], onPress, { ...options, className: 'sim-arcade' });
    },
    check: (text, checked, onChange, { disabled } = {}) => h('label', { className: 'sim-check' },
      h('input', { type: 'checkbox', checked, disabled: disabled || !interactive, on: { change: onChange } }),
      h('span', { textContent: text })),
    title(text, line) {
      const heading = h('p', { className: 'sim-title' });
      pixelText(heading, text);
      return h('div', {}, heading, h('p', { className: 'sim-meta', textContent: line }));
    },
  };

  function drawMenu() {
    menu.replaceChildren(h('p', { className: 'sim-brand' }, sprite(mascot('pronto'), 'sim-mini'), h('span', { textContent: 'Nítido PC' })),
      ...channels.map(([id, label], index) => {
        const open = playable.includes(id);
        const parts = [sprite(icons[id] || icons.ajustes, 'sim-icon'), h('span', { textContent: label }), h('i', { textContent: String(index).padStart(2, '0') })];
        const className = 'sim-tab' + (id === channel ? ' current' : '') + (open ? '' : ' locked');
        if (!interactive || !open) return h('span', { className, title: open ? label : label + ': não faz parte da simulação' }, ...parts);
        return h('button', { type: 'button', className, 'aria-current': id === channel ? 'true' : undefined,
          on: { click: () => { stopTour(); show(id); onChannel(id); } } }, ...parts);
      }));
  }

  const controls = () => [...content.querySelectorAll('button, input')];
  const nameOf = (node) => (node.type === 'checkbox' ? node.parentElement : node).textContent;

  function render() {
    painters = [];
    // The screen is rebuilt, so remember where the keyboard was.
    const held = content.contains(document.activeElement) ? { name: nameOf(document.activeElement), at: controls().indexOf(document.activeElement) } : null;
    content.replaceChildren(...views[channel](app).filter(Boolean));
    const wanted = wantsFocus && content.querySelector('[data-focus]');
    if (wanted) wantsFocus = false;
    const target = wanted || (held && (controls().find((node) => nameOf(node) === held.name) || controls()[held.at]));
    target?.focus({ preventScroll: true });
  }

  function show(id) {
    if (id !== channel) wantsFocus = false;
    channel = id;
    drawMenu();
    render();
    const [slice, start] = starters[id];
    if (state[slice].phase === 'idle') start(app);
  }

  function stopTour() {
    tour += 1;
    shell.classList.remove('touring');
  }

  /** Walks through a cleanup and its restore, pointing at each button before pressing it. */
  async function play() {
    stopTour();
    const mine = tour;
    const going = () => mine === tour;
    generation += 1;
    state = fresh();
    shell.classList.add('touring');
    onChannel('inicio');
    show('inicio');
    const press = async (point, reading) => {
      for (let tries = 0; tries < 100 && going(); tries += 1) {
        const target = content.querySelector('[data-point="' + point + '"]:not(:disabled)');
        if (target) {
          await wait(reading);
          if (!going()) return;
          target.classList.add('pointed');
          await wait(900);
          if (going()) target.click();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    await press('clean', 900);
    await press('yes', 1400);
    await press('restore', 3200);
    if (going()) shell.classList.remove('touring');
  }

  // Any touch or key from the visitor takes over from the tour.
  for (const type of ['pointerdown', 'keydown']) shell.addEventListener(type, stopTour);

  drawMenu();
  render();
  host.replaceChildren(shell);

  return {
    show: (id) => { stopTour(); show(id); },
    play,
    reset() {
      stopTour();
      generation += 1;
      state = fresh();
      show(channel);
    },
  };
}

/** Runs start once, when the element is first on screen. */
export function whenSeen(element, start, share = 0.35) {
  const watcher = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watcher.disconnect();
    start();
  }, { threshold: share });
  watcher.observe(element);
}
