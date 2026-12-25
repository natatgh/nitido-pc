import { badge, byId, bytes, element, files, request, status, text } from './api-client.js';
import { analyze, askToClean } from './cleanup.js';
import { blocks, icons, mascot, pixelText, sprite } from './pixel.js';

const diskBlocks = 60;
const driveBlocks = 40;
const meterBlocks = 12;
const megabyte = 1024 ** 2;
const trophies = [
  { name: 'Primeira faxina', goal: '1 arquivo na Lixeira', won: (score) => score.files >= 1 },
  { name: 'Mão cheia', goal: '10 arquivos na Lixeira', won: (score) => score.files >= 10 },
  { name: 'Peso pena', goal: '100 MB separados', won: (score) => score.bytes >= 100 * megabyte },
  { name: 'Peso pesado', goal: '1 GB separado', won: (score) => score.bytes >= 1024 * megabyte },
];

let volume = null;
let reviewable = null;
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

/** The free space, in the lettering of the display. */
function showFree(value) {
  const [number, unit = ''] = Number.isFinite(value) ? bytes(value).split(/\s/) : ['—'];
  pixelText(byId('disk-free'), number, { led: true });
  text('disk-unit', unit);
}

/** Occupied, what can leave and free, in blocks. */
function drawDisk() {
  const known = volume?.totalBytes > 0;
  const share = (value) => (known ? Math.round((value / volume.totalBytes) * diskBlocks) : 0);
  const used = share(known ? volume.totalBytes - volume.freeBytes : 0);
  // Any amount to review lights at least one block, so it can be seen.
  const junk = Math.min(used, reviewable ? Math.max(1, share(reviewable)) : 0);
  blocks(byId('disk-blocks'), diskBlocks, (index) => {
    if (index < used - junk) return 'used';
    return index < used ? 'junk' : 'off';
  });
  byId('disk-blocks').setAttribute('aria-label', known ?
    Math.round((1 - volume.freeBytes / volume.totalBytes) * 100) + '% do disco ocupado' : 'Ocupação desconhecida');
}

const levelOf = (share) => (share < 0.1 ? 'bad' : share < 0.2 ? 'warn' : 'ok');
const states = {
  bad: ['Quase cheio', 'Limpe agora e procure arquivos grandes e parados.'],
  warn: ['Ficando cheio', 'Uma limpeza e uma olhada nos arquivos grandes ajudam.'],
  ok: ['Espaço de sobra', 'Não há pressa para limpar.'],
};

/** When the scan is a drop in the disk, say so and point to what can free more. */
function drawImpact() {
  const box = byId('home-impact');
  const share = volume?.totalBytes > 0 && reviewable !== null ? reviewable / volume.totalBytes : null;
  const full = volume?.totalBytes > 0 && levelOf(volume.freeBytes / volume.totalBytes) !== 'ok';
  box.hidden = !(share !== null && share < 0.02 && full);
  if (box.hidden) return;
  box.replaceChildren('Isso muda pouco em um disco deste tamanho. Para liberar mais, veja ',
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
  text('state-title', title + ': ' + Math.round(share * 100) + '% livre de ' + bytes(volume.totalBytes));
  text('state-detail', advice);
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

function refresh() {
  if (refreshing) return refreshing;
  clearTimeout(refreshTimer);
  refreshing = (async () => {
    try {
      const system = await request('/api/diagnostics');
      volume = system.volume;
      meter('cpu', system.cpuPercent);
      meter('memory', Math.round((1 - system.memoryFreeBytes / system.memoryTotalBytes) * 100));
      meter('disk', system.diskActivityPercent);
      showFree(volume?.totalBytes > 0 ? volume.freeBytes : null);
      drawDisk();
      drawState();
      drawImpact();
      status('diagnostics-status', '');
    } catch (error) {
      ['cpu', 'memory', 'disk'].forEach((id) => meter(id, null));
      if (!volume) drawState();
      status('diagnostics-status', error.message || 'Diagnóstico indisponível.', true);
    } finally {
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
  drawDisk();
  drawImpact();
  byId('home-empty').hidden = true;
  byId('home-categories').replaceChildren(...plan.categories.map((category) => element('li', {},
    element('span', { textContent: category.label }),
    element('strong', { textContent: category.available ? bytes(category.bytes) : 'Não há' }))));
  showActions(count > 0);
  const found = count ? files(count) + ' sem alterações há pelo menos ' + plan.minimumAgeDays + ' dias.' : 'Nada para limpar agora.';
  say(count ? 'achou' : 'limpo', plan.cancelled ? 'Parei no meio. Nada veio marcado.' : found);
  const unread = plan.categories.filter((category) => category.partial).map((category) => category.label);
  const partial = unread.length ? 'Parte de ' + unread.join(' e de ') + ' não pôde ser lida. O total pode ser maior.' : '';
  status('home-status', plan.cancelled ? 'Varredura cancelada: resultado parcial.' : partial);
}

async function smartScan() {
  byId('smart-scan').disabled = true;
  byId('inicio').classList.add('scanning');
  say('procurando', 'Procurando arquivos que podem sair.');
  status('home-status', '');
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
  byId('home-review-total').hidden = !found;
  byId('home-bin').hidden = !cleaned;
  const scan = byId('smart-scan');
  const quiet = found || cleaned;
  scan.classList.toggle('quiet', quiet);
  if (quiet) scan.textContent = 'Varrer de novo';
  else pixelText(scan, 'Varrer');
}

function showSelection({ detail }) {
  text('home-found', bytes(detail.size));
  text('home-detail', detail.count ? 'para enviar à Lixeira, em ' + files(detail.count) : 'Nada marcado. Use Escolher itens.');
  byId('home-clean').disabled = detail.count === 0;
}

/** After a cleanup the earlier total is stale. */
function forget() {
  reviewable = null;
  drawImpact();
  byId('home-empty').hidden = false;
  text('home-empty', 'Varra de novo para ver o que sobrou.');
  byId('home-categories').replaceChildren();
  showActions(false, true);
  status('home-status', '');
  say('limpo', 'Pronto, foi para a Lixeira. O espaço só volta quando ela for esvaziada.');
  refresh();
}

export function setupHome() {
  document.addEventListener('nitido:limpeza', forget);
  document.addEventListener('visibilitychange', followMetrics);
  document.addEventListener('nitido:tela', followMetrics);
  window.addEventListener('pagehide', () => clearTimeout(refreshTimer));
  window.addEventListener('pageshow', followMetrics);
  byId('smart-scan').addEventListener('click', smartScan);
  byId('home-clean').addEventListener('click', askToClean);
  document.addEventListener('nitido:selecao', showSelection);
  document.addEventListener('nitido:analise', showPlan);
  byId('buddy').replaceChildren(sprite(mascot('pronto'), 'mascot pronto'));
  showFree(null);
  ['cpu', 'memory', 'disk'].forEach((id) => meter(id, null));
  drawDisk();
  refresh();
  // Scanning only reads, so it starts by itself.
  smartScan();
}
