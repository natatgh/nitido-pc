import { RequestError } from './errors.js';
import { iconPaths, matchInstalled, readIcons, readShortcuts, readStoreApps, storeIcons, withShortcut } from './icons.js';
import { readInstalled } from './installed.js';
import { begin, note, totals } from './progress.js';
import { parseUpgrades, readable, runWinget } from './winget.js';

const minute = 60 * 1000;

/** Programs with a newer version, updated one at a time through winget. */
export function createUpdates({ winget = runWinget, installed = readInstalled, pictures = readIcons, shortcuts = readShortcuts, storeApps = readStoreApps } = {}) {
  let items = null;
  let jobs = {};
  let queue = [];
  let running = null;

  const report = (text) => {
    const { lines, progress } = readable(text);
    lines.forEach((line) => note('updates', line));
    if (progress) totals('updates', 'baixando: ' + progress);
  };

  const present = () => ({
    checked: items !== null,
    busy: running !== null,
    items: (items || []).map((item) => ({ ...item, state: 'idle', message: '', ...jobs[item.id] })),
  });

  async function list() {
    return present();
  }

  async function check() {
    if (running) throw new RequestError('Espere as atualizações em andamento terminarem.', 409);
    begin('updates');
    note('updates', 'perguntando ao winget o que tem versão nova');
    const answer = await winget(['upgrade', '--disable-interactivity'], { timeout: 3 * minute, onText: report });
    const found = parseUpgrades(answer.output);
    if (answer.code !== 0 && !found.length) {
      throw new RequestError('O winget não respondeu. Ele vem com o Instalador de Aplicativo da Microsoft Store.', 422);
    }
    items = found;
    jobs = {};
    return present();
  }

  async function install(id) {
    jobs = { ...jobs, [id]: { state: 'running', message: 'Baixando e instalando…' } };
    note('updates', 'atualizando ' + id);
    const answer = await winget(['upgrade', '--id', id, '--exact', '--silent', '--accept-package-agreements', '--disable-interactivity'],
      { timeout: 30 * minute, onText: report }).catch(() => ({ code: null }));
    totals('updates', '');
    const done = answer.code === 0;
    const reason = answer.code === null ? 'O winget não terminou.' :
      'Não atualizou (código ' + (answer.code >>> 0).toString(16) + '). Feche o programa e tente de novo.';
    note('updates', id + ': ' + (done ? 'atualizado' : reason));
    jobs = { ...jobs, [id]: done ? { state: 'done', message: 'Atualizado.' } : { state: 'failed', message: reason } };
  }

  async function drain() {
    while (queue.length) await install(queue.shift());
    running = null;
  }

  /** Starts updating the chosen programs in the background. */
  async function update({ ids } = {}) {
    if (running) throw new RequestError('Espere as atualizações em andamento terminarem.', 409);
    const known = new Set((items || []).map((item) => item.id));
    const valid = Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    if (!valid) throw new RequestError('Procure atualizações de novo.');
    queue = [...ids];
    begin('updates');
    jobs = { ...jobs, ...Object.fromEntries(ids.map((id) => [id, { state: 'waiting', message: 'Na fila.' }])) };
    running = Promise.resolve().then(drain);
    return { started: ids.length };
  }

  const settled = () => running || Promise.resolve();

  /** Pictures taken from the installed program each update belongs to, when one can be told apart. */
  async function icons() {
    if (!items?.length) return { icons: {} };
    const entries = await installed().catch(() => []);
    const links = await shortcuts();
    const wanted = items.map((item) => {
      const entry = matchInstalled(item.name, item.id, entries);
      return { id: item.id, paths: withShortcut(entry ? iconPaths(entry) : [], item.name, links, item.id) };
    });
    const found = await pictures(wanted);
    const missing = items.filter((item) => !found[item.id]);
    return { icons: missing.length ? { ...found, ...storeIcons(missing, await storeApps()) } : found };
  }

  return { list, check, update, icons, settled };
}
