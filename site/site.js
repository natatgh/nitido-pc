/** Draws the headline in the app's pixel lettering and runs the simulated console. */
import { pixelText, textCells } from './pixel.js';
import { createConsole, whenSeen } from './sim/console.js';
import { still } from './sim/kit.js';

for (const line of document.querySelectorAll('[data-px]')) {
  const content = line.textContent.trim();
  pixelText(line, content);
  line.style.setProperty('--cells', textCells(content).width);
}

const captions = {
  inicio: 'Início: aperte Limpar, confirme e depois traga tudo de volta.',
  limpeza: 'Limpeza: desmarque uma área ou abra a lista antes de limpar.',
  mapa: 'Mapa: entre numa pasta para ver o que pesa dentro dela.',
  copias: 'Cópias: marque os repetidos e veja que um de cada sempre fica.',
};

const tabs = [...document.querySelectorAll('[role="tab"]')];
const panel = document.getElementById('visor');

function select(id) {
  for (const tab of tabs) {
    const current = tab.dataset.shot === id;
    tab.setAttribute('aria-selected', String(current));
    tab.tabIndex = current ? 0 : -1;
    if (current) panel.setAttribute('aria-labelledby', tab.id);
  }
  document.getElementById('visor-texto').textContent = captions[id];
}

const mini = document.getElementById('mini');
const preview = document.createElement('div');
preview.setAttribute('aria-hidden', 'true');
const hero = createConsole(preview, { interactive: false });
mini.replaceChildren(preview);
whenSeen(mini, () => hero.show('inicio'), 0.2);

const stage = document.getElementById('simulador');
const simulator = createConsole(stage, { onChannel: select });
whenSeen(stage, () => simulator.show(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true').dataset.shot), 0.25);

document.querySelector('.tour').hidden = false;
document.getElementById('assistir').addEventListener('click', () => simulator.play());
document.getElementById('recomecar').addEventListener('click', () => simulator.reset());
select('inicio');

tabs.forEach((tab, index) => {
  const open = () => {
    select(tab.dataset.shot);
    simulator.show(tab.dataset.shot);
  };
  tab.addEventListener('click', open);
  tab.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
});

if (!still()) {
  for (const section of [document.getElementById('como'), document.getElementById('fica')]) {
    if (section.getBoundingClientRect().top < innerHeight) continue;
    section.classList.add('waiting');
    whenSeen(section, () => section.classList.remove('waiting'), 0.2);
  }
}
