import { byId, bytes, element, ptNumber, request, status, text } from './api-client.js';
import { openCleanup, setupCleanup } from './cleanup.js';
import { setupCopies } from './copies.js';
import { setupDiskMap } from './diskmap.js';
import { loadTrophies, setupHome, showDrives } from './home.js';
import { setupLarge } from './large.js';
import { icons, mascot, pixelText, sprite } from './pixel.js';
import { openStartup, setupStartup } from './startup.js';
import { loadTools } from './tools.js';
import { openReport, setupReport } from './report.js';
import { loadTrash, setupTrash } from './trash.js';
import { setupLeftovers } from './leftovers.js';
import { loadPrograms, setupPrograms } from './programs.js';
import { openUpdates, setupUpdates } from './updates.js';
import { loadTweaks, setupTweaks } from './tweaks.js';
import { setupWindow } from './window.js';
import { setupVersion } from './version.js';

const areas = [
  ['downloads', 'Downloads'], ['documents', 'Documentos'], ['desktop', 'Área de Trabalho'],
  ['pictures', 'Imagens'], ['videos', 'Vídeos'], ['music', 'Músicas'], ['profile', 'Perfil inteiro'],
];
const scanButtons = [...document.querySelectorAll('[data-area]')];
let latestScan;

function presentScan(result) {
  byId('scan-result').hidden = false;
  text('result-title', result.area);
  text('result-detail', ptNumber.format(result.files) + ' arquivos · ' + bytes(result.bytes));
  byId('candidate-detail').hidden = result.minimumCandidateAgeDays === null;
  text('candidate-detail', ptNumber.format(result.candidateFiles) + ' arquivos sem alterações há pelo menos ' +
    result.minimumCandidateAgeDays + ' dias, somando ' + bytes(result.candidateBytes) + '. Estimativa para revisão.');
  byId('largest-wrap').hidden = result.largest.length === 0;
  byId('largest').replaceChildren(...result.largest.map((file) => element('tr', {},
    element('td', { textContent: file.relative }), element('td', { textContent: bytes(file.bytes) }))));
}

async function scan(area) {
  scanButtons.forEach((button) => { button.disabled = true; });
  byId('scan-result').hidden = true;
  latestScan = undefined;
  status('scan-status', 'Analisando arquivos…');
  try {
    latestScan = await request('/api/scan/' + area);
    presentScan(latestScan);
    let message = latestScan.partial ? 'A análise é parcial. A varredura teve itens inacessíveis ou atingiu seu limite.' :
      'Análise concluída.';
    if (latestScan.links) message += ' Links ignorados: ' + latestScan.links + '.';
    status('scan-status', message);
  } catch (error) {
    status('scan-status', error.message || 'Análise indisponível.', true);
  } finally {
    scanButtons.forEach((button) => { button.disabled = false; });
  }
}

function exportScan() {
  if (!latestScan) return;
  const report = { exportedAt: new Date().toISOString(), ...latestScan };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  element('a', { href: url, download: 'nitido-pc-analise.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** One screen at a time, chosen by the address fragment. */
function showView() {
  const views = [...document.querySelectorAll('.view')];
  const current = views.find((view) => '#' + view.id === location.hash) || views[0];
  views.forEach((view) => { view.hidden = view !== current; });
  document.dispatchEvent(new CustomEvent('nitido:tela', { detail: current.id }));
  document.querySelectorAll('nav a').forEach((link) => {
    if (link.hash === '#' + current.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  byId('conteudo').scrollTop = 0;
  // In a narrow program window the whole screen area scrolls instead of the page.
  document.querySelector('.shell').scrollTop = 0;
  if (current.id === 'limpeza') openCleanup();
  if (current.id === 'ao-ligar') openStartup();
  if (current.id === 'lixeira') loadTrash();
  if (current.id === 'inicio') loadTrophies();
  if (current.id === 'relatorio') openReport();
  if (current.id === 'ajustes') loadTweaks();
  if (current.id === 'ferramentas') loadTools();
  if (current.id === 'atualizacoes') openUpdates();
  if (current.id === 'programas') loadPrograms();
}

function decorate() {
  document.querySelectorAll('[data-pixel]').forEach((node) => pixelText(node, node.textContent));
  document.querySelectorAll('[data-icon]').forEach((link) => {
    const name = link.textContent.trim();
    link.title = name;
    link.replaceChildren(sprite(icons[link.dataset.icon], 'icon'), element('span', { className: 'nav-text', textContent: name }));
  });
  document.querySelectorAll('[data-sprite]').forEach((node) => node.append(sprite(mascot('pronto'), 'mini')));
  document.querySelectorAll('.view:not(#inicio) .page-heading').forEach((heading) => {
    heading.prepend(sprite(icons[heading.closest('.view').id], 'badge'));
  });
}

decorate();
setupWindow();
function offer(options, selects = '[data-areas]', driveOptions = false) {
  document.querySelectorAll(selects).forEach((select) => {
    select.append(...options.map(([value, textContent]) => {
      const option = element('option', { value, textContent });
      if (driveOptions) option.dataset.driveOption = 'true';
      return option;
    }));
  });
}
function offerDrives({ drives }) {
  const selected = [...document.querySelectorAll('[data-areas]')].map((select) => [select, select.value]);
  document.querySelectorAll('option[data-drive-option]').forEach((option) => option.remove());
  offer(drives.map((drive) => [drive.id,
    'Disco ' + drive.letter + ': · ' + bytes(drive.free) + ' livres' + (drive.removable ? ' · removível, sem Lixeira' : '')]), '[data-areas]', true);
  for (const [select, previous] of selected) {
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
    else {
      select.value = select.hasAttribute('data-all') ? 'all' : 'profile';
      select.dispatchEvent(new Event('change'));
    }
  }
  showDrives(drives);
  text('drives-detail', drives.length ? '' : 'Nenhum outro disco conectado foi encontrado. Todos os discos inclui seu perfil no disco do Windows.');
}

async function refreshDrives() {
  byId('drives-refresh').disabled = true;
  try {
    offerDrives(await request('/api/map/areas', {}));
  } catch {
    text('drives-detail', 'Não foi possível listar os outros discos. Clique em Procurar discos de novo para tentar novamente.');
  } finally {
    byId('drives-refresh').hidden = false;
    byId('drives-refresh').disabled = false;
  }
}
offer(areas);
offer([['all', 'Todos os discos · seu perfil e as outras unidades conectadas']], '[data-all]');
document.querySelectorAll('[data-all]').forEach((select) => { select.value = 'all'; });
// Other drives are only offered while they are plugged in.
refreshDrives();
byId('drives-refresh').addEventListener('click', refreshDrives);
document.addEventListener('click', (event) => {
  const link = event.target.closest('[data-map-root], [data-big-root]');
  if (!link) return;
  const select = byId(link.dataset.mapRoot ? 'map-root' : 'big-root');
  if (select.disabled) {
    event.preventDefault();
    text('drives-detail', 'Aguarde a análise em andamento terminar para escolher outra área.');
    return;
  }
  const value = link.dataset.mapRoot || link.dataset.bigRoot;
  if (select.value !== value) {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }
});
byId('export').addEventListener('click', exportScan);
scanButtons.forEach((button) => button.addEventListener('click', () => scan(button.dataset.area)));
setupHome();
setupCleanup();
setupDiskMap();
setupCopies();
setupLarge();
setupUpdates();
setupPrograms();
setupLeftovers();
setupTrash();
setupStartup();
setupTweaks();
setupReport();
window.addEventListener('hashchange', showView);
showView();
setupVersion();
