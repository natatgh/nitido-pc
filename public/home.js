import { badge, byId, bytes, element, files, request, status, text } from './api-client.js';
import { analyze, askToClean } from './cleanup.js';
import { blocks, icons, mascot, pixelText, sprite } from './pixel.js';

const ptTime = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium' });
const diskBlocks = 48;
const driveBlocks = 40;
const meterBlocks = 12;
const megabyte = 1024 ** 2;
const trophies = [
  { name: 'Primeira faxina', goal: '1 arquivo na Lixeira', won: (score) => score.files >= 1 },
  { name: 'Mão cheia', goal: '10 arquivos', won: (score) => score.files >= 10 },
  { name: 'Peso pena', goal: '100 MB separados', won: (score) => score.bytes >= 100 * megabyte },
  { name: 'Peso pesado', goal: '1 GB separado', won: (score) => score.bytes >= 1024 * megabyte },
];

let volume = null;
let reviewable = null;
let showAfter = false;
let refreshTimer = null;
let refreshing = null;
const homeVisible = () => !document.hidden && !byId('inicio').hidden;

function followMetrics() {
  clearTimeout(refreshTimer);
  if (homeVisible()) refresh();
}

function say(mood, line) {
  byId('buddy').replaceChildren(sprite(mascot(mood), 'mascot ' + mood));
  text('buddy-line', line);
}

function step(current) {
  byId('quest').querySelectorAll('li').forEach((item) => {
    const position = Number(item.dataset.step);
    item.className = position < current ? 'done' : position === current ? 'now' : '';
    if (position === current) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
}

function showTotal(value) {
  const [number, unit = ''] = value === null ? ['—'] : bytes(value).split(/\s/);
  pixelText(byId('home-found'), number, { led: true });
  text('home-unit', unit);
  blocks(byId('home-blocks'), 32, () => (value ? 'junk' : 'off'));
}

/** "Depois" is a projection: it assumes the files are moved and the bin emptied. */
function drawDisk() {
  const known = volume?.totalBytes > 0;
  const share = (value) => (known ? Math.round((value / volume.totalBytes) * diskBlocks) : 0);
  const used = share(known ? volume.totalBytes - volume.freeBytes : 0);
  // Any amount to review lights at least one block, so it can be seen.
  const junk = Math.min(used, reviewable ? Math.max(1, share(reviewable)) : 0);
  blocks(byId('disk-blocks'), diskBlocks, (index) => {
    if (index < used - junk) return 'used';
    return index < used && !showAfter ? 'junk' : 'off';
  });
  byId('disk-blocks').setAttribute('aria-label', (showAfter ? 'Projeção depois da limpeza' : 'Disco agora') +
    ': ' + (showAfter ? used - junk : used) + ' de ' + diskBlocks + ' blocos ocupados');
  byId('disk-after-button').disabled = reviewable === null;
  byId('disk-before-button').setAttribute('aria-pressed', String(!showAfter));
  byId('disk-after-button').setAttribute('aria-pressed', String(showAfter));
  text('disk-forecast', reviewable === null || !known ? 'A projeção aparece depois da varredura.' :
    'Projeção: ' + bytes(volume.freeBytes + reviewable) + ' livres se você limpar o que foi listado e esvaziar a Lixeira.');
}

const levelOf = (share) => (share < 0.1 ? 'bad' : share < 0.2 ? 'warn' : 'ok');
const states = {
  bad: ['Seu disco está quase cheio', 'Vale limpar agora e procurar arquivos grandes e parados.'],
  warn: ['Seu disco está ficando cheio', 'Uma limpeza e uma olhada nos arquivos grandes ajudam.'],
  ok: ['Seu disco tem espaço de sobra', 'Dá para manter assim com uma limpeza de vez em quando.'],
};

/** When the scan is a drop in the disk, say so and point to what can free more. */
function drawImpact() {
  const box = byId('home-impact');
  const share = volume?.totalBytes > 0 && reviewable !== null ? reviewable / volume.totalBytes : null;
  const full = volume?.totalBytes > 0 && levelOf(volume.freeBytes / volume.totalBytes) !== 'ok';
  box.hidden = !(share !== null && share < 0.02 && full);
  if (box.hidden) return;
  const percent = (share * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  box.replaceChildren('Isso é só ' + percent + '% do disco. Para liberar mais, veja ',
    element('a', { href: '#grandes', textContent: 'Grandes e antigos' }), ', ',
    element('a', { href: '#copias', textContent: 'Cópias' }), ' e ',
    element('a', { href: '#programas', textContent: 'Desinstalar' }), '.');
}

/** One sentence on how the Windows disk is, coloured by how full it is. */
function drawState() {
  const box = byId('home-state');
  if (!(volume?.totalBytes > 0)) {
    box.dataset.level = '';
    text('state-title', 'Disco indisponível');
    text('state-detail', 'Não foi possível medir o espaço agora.');
    return;
  }
  const share = volume.freeBytes / volume.totalBytes;
  const [title, advice] = states[levelOf(share)];
  box.dataset.level = levelOf(share);
  text('state-title', title + ': ' + bytes(volume.freeBytes) + ' livres de ' + bytes(volume.totalBytes));
  text('state-detail', Math.round(share * 100) + '% livre. ' + advice);
}

/** The other drives, one line each: letter, how full and how much is left. */
export function showDrives(drives) {
  byId('drives-list').replaceChildren(...drives.map((drive) => {
    const known = drive.total > 0;
    const share = known ? drive.free / drive.total : 1;
    const level = known ? levelOf(share) : '';
    const bar = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    bar.setAttribute('class', 'drive-blocks');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', known ? Math.round((1 - share) * 100) + '% ocupado' : 'Ocupação desconhecida');
    const lit = known ? Math.round((1 - share) * driveBlocks) : 0;
    blocks(bar, driveBlocks, (index) => (index >= lit ? 'off' : level === 'bad' ? 'low' : level === 'warn' ? 'junk' : 'used'));
    const row = element('li', {},
      element('b', { textContent: drive.letter + ':' }), bar,
      element('span', { className: 'drive-free', textContent: bytes(drive.free) + ' livres' + (known ? ' de ' + bytes(drive.total) : '') +
        (drive.removable ? ' · removível, sem Lixeira' : '') }));
    row.dataset.level = level;
    return row;
  }));
}

function meter(id, percent) {
  const known = Number.isFinite(percent);
  const lit = known ? Math.round((percent / 100) * meterBlocks) : 0;
  blocks(byId(id + '-meter'), meterBlocks, (index) => (index >= lit ? 'off' : percent >= 85 ? 'hot' : 'on'));
  text(id + '-value', known ? percent + '%' : '—');
}

function refresh(manual = false) {
  if (refreshing) return refreshing;
  clearTimeout(refreshTimer);
  refreshing = (async () => {
    byId('refresh').disabled = true;
    if (manual || !volume) status('diagnostics-status', 'Lendo o diagnóstico…');
    try {
      const system = await request('/api/diagnostics');
      volume = system.volume;
      const known = volume?.totalBytes > 0;
      meter('cpu', system.cpuPercent);
      meter('memory', Math.round((1 - system.memoryFreeBytes / system.memoryTotalBytes) * 100));
      meter('disk', system.diskActivityPercent);
      text('system-detail', system.platform + ' · ' + system.threads + ' processadores lógicos · ' +
        bytes(system.memoryFreeBytes) + ' de memória disponíveis');
      text('disk-detail', known ? bytes(volume.freeBytes) + ' livres de ' + bytes(volume.totalBytes) : 'Indisponível');
      drawDisk();
      drawState();
      drawImpact();
      status('diagnostics-status', 'Ao vivo · ' + ptTime.format(new Date(system.collectedAt)) + '.');
    } catch (error) {
      ['cpu', 'memory', 'disk'].forEach((id) => meter(id, null));
      status('diagnostics-status', error.message || 'Diagnóstico indisponível.', true);
    } finally {
      byId('refresh').disabled = false;
      refreshing = null;
      if (homeVisible()) refreshTimer = setTimeout(refresh, 2000);
    }
  })();
  return refreshing;
}

/** Trophies come only from the real history of what this app sent to the Recycle Bin. */
export async function loadTrophies() {
  try {
    const { items } = await request('/api/trash/list', {});
    badge('lixeira', items.some((item) => item.available));
    const score = { files: items.length, bytes: items.reduce((total, item) => total + item.bytes, 0) };
    text('trophy-count', trophies.filter((trophy) => trophy.won(score)).length + ' de ' + trophies.length);
    text('trophy-score', score.files ? files(score.files) + ' no histórico da Lixeira · ' + bytes(score.bytes) :
      'Nada na Lixeira pelo Nítido PC ainda.');
    byId('trophies').replaceChildren(...trophies.map((trophy) => {
      const won = trophy.won(score);
      return element('li', { className: won ? 'won' : '' }, sprite(icons.trofeu, 'cup'),
        element('strong', { textContent: trophy.name }),
        element('span', { textContent: (won ? 'Conquistada · ' : 'Bloqueada · ') + trophy.goal }));
    }));
  } catch (error) {
    text('trophy-score', error.message || 'Conquistas indisponíveis agora.');
  }
}

/** Every scan updates the first screen, wherever it was started. */
function showPlan({ detail: plan }) {
  const count = plan.categories.reduce((total, category) => total + category.files, 0);
  reviewable = plan.categories.reduce((total, category) => total + category.bytes, 0);
  showTotal(reviewable);
  // The projection is available at once, without waiting for new measures.
  drawDisk();
  drawImpact();
  text('home-detail', files(count) + ' sem alterações há pelo menos ' + plan.minimumAgeDays + ' dias. Estimativa.');
  byId('home-categories').replaceChildren(...plan.categories.map((category) => element('li', {},
    element('span', { textContent: category.label }),
    element('strong', { textContent: category.available ? bytes(category.bytes) : 'Não há' }))));
  showActions(count > 0);
  step(count ? 2 : 1);
  const found = count ? 'Achei coisa! Já marquei. É só apertar LIMPAR.' : 'Nada para limpar agora.';
  say(count ? 'achou' : 'limpo', plan.cancelled ? 'Parei no meio. Nada veio marcado.' : found);
  const unread = plan.categories.filter((category) => category.partial).map((category) => category.label);
  const partial = unread.length ? 'Parte de ' + unread.join(' e de ') + ' não pôde ser lida (itens bloqueados ou limite da busca). O total pode ser maior.' :
    'Varredura concluída.';
  status('home-status', plan.cancelled ? 'Varredura cancelada: resultado parcial.' : partial);
}

async function smartScan() {
  byId('smart-scan').disabled = true;
  byId('inicio').classList.add('scanning');
  say('procurando', 'Vasculhando as pastas… um instante.');
  status('home-status', 'Procurando arquivos que podem ser revisados…');
  try {
    await analyze('home-status');
    await refresh();
  } catch (error) {
    say('pronto', 'Não consegui varrer. Veja a mensagem abaixo.');
    status('home-status', error.message || 'Varredura indisponível.', true);
  } finally {
    byId('inicio').classList.remove('scanning');
    byId('smart-scan').disabled = false;
  }
}

/**
 * The main action follows the state: scan, then clean, then empty the Recycle Bin, because moved
 * files still take the disk. Scanning again steps back into a plain link.
 */
function showActions(found, cleaned = false) {
  byId('home-clean').hidden = !found;
  byId('home-review').hidden = !found;
  byId('home-selected').hidden = !found;
  byId('home-bin').hidden = !cleaned;
  const scan = byId('smart-scan');
  const quiet = found || cleaned;
  scan.classList.toggle('quiet', quiet);
  if (quiet) scan.textContent = 'Varrer de novo';
  else pixelText(scan, 'Varrer');
}

function showSelection({ detail }) {
  text('home-selected', 'Selecionado: ' + bytes(detail.size) + ' · ' + files(detail.count));
  byId('home-clean').disabled = detail.count === 0;
}

/** After a cleanup the earlier total is stale. */
function forget() {
  reviewable = null;
  showAfter = false;
  drawImpact();
  showTotal(null);
  text('home-detail', 'Faça uma nova varredura para medir.');
  byId('home-categories').replaceChildren();
  showActions(false, true);
  status('home-status', '');
  step(3);
  say('limpo', 'Rodada feita! O espaço só volta quando a Lixeira for esvaziada.');
  refresh();
}

export function setupHome() {
  document.addEventListener('nitido:limpeza', forget);
  byId('refresh').addEventListener('click', () => refresh(true));
  document.addEventListener('visibilitychange', followMetrics);
  document.addEventListener('nitido:tela', followMetrics);
  window.addEventListener('pagehide', () => clearTimeout(refreshTimer));
  window.addEventListener('pageshow', followMetrics);
  byId('smart-scan').addEventListener('click', smartScan);
  byId('home-clean').addEventListener('click', askToClean);
  document.addEventListener('nitido:selecao', showSelection);
  document.addEventListener('nitido:analise', showPlan);
  byId('disk-before-button').addEventListener('click', () => { showAfter = false; drawDisk(); });
  byId('disk-after-button').addEventListener('click', () => { showAfter = true; drawDisk(); });
  byId('buddy').replaceChildren(sprite(mascot('pronto'), 'mascot pronto'));
  showTotal(null);
  step(1);
  ['cpu', 'memory', 'disk'].forEach((id) => meter(id, null));
  drawDisk();
  refresh();
  // Scanning only reads, so it starts by itself.
  smartScan();
}
