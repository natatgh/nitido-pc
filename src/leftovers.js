import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveRoot, revalidate } from './eligibility.js';
import { RequestError } from './errors.js';
import { readInstalled } from './installed.js';
import { note, sample, size, totals } from './progress.js';
import { windowsBin } from './recycle.js';
import { sendChecked } from './send.js';
import { createTrash } from './trash.js';
import { buildTree } from './tree.js';

const day = 24 * 60 * 60 * 1000;
const ages = [30, 60, 90, 180, 365];
const defaultAge = 60;
const filesPerFolder = 2000;
const shownFolders = 60;
const shownFiles = 5;
// Windows itself, shared stores and places that keep keys, passwords or wallets.
const protectedName = /^\.|microsoft|windows|^(packages|temp|programs|comms|publishers|virtualstore|history|crashdumps|d3dscache|connecteddevicesplatform|nitidopc|nvidia|nvidiacorporation|amd|intel|google|mozilla|npm|npmcache|pip|pnpm.*|yarn|identities|credentials|protect|crypto|systemcertificates|elevateddiagnostics|packagecache|speech|adobe)$|ssh|gnupg|vault|wallet|bitcoin|ethereum|electrum|exodus|ledger|keepass|bitwarden|1password|sign|backup/;

// A folder holding saved games, keys or sign-in data is never offered.
const keepsData = /(^|[\\/])(saves?|saved|savegames?|minecraftworlds|worlds)[\\/]|\.(sav|save|key|pem|pfx|p12|kdbx|wallet|ovpn|msi|msp)$|token|credential|password|secret/i;

const plain = (value) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/(?!^)\./g, '');

export function leftoverAreas(home = homedir()) {
  const area = (id, label, ...parts) => ({ id, label, path: () => join(home, 'AppData', ...parts), within: () => home });
  return [area('local', 'AppData\\Local', 'Local'), area('roaming', 'AppData\\Roaming', 'Roaming')];
}

async function programFolders(env = process.env) {
  const places = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')];
  const lists = await Promise.all(places.filter(Boolean).map((place) => readdir(place).catch(() => [])));
  return lists.flat();
}

/**
 * What ties a folder name to something still installed. Whole names (programs, publishers and
 * program folders) also match by part; single words and path segments only match exactly.
 */
function installedNames(entries, folders) {
  const whole = new Set();
  const exact = new Set();
  const add = (set, value) => {
    const name = plain(value || '');
    if (name.length >= 3) set.add(name);
  };
  folders.forEach((folder) => add(whole, folder));
  for (const entry of entries) {
    for (const value of [entry.name, entry.publisher]) {
      add(whole, value);
      String(value || '').split(/[\s,()]+/).forEach((word) => add(exact, word));
    }
    for (const path of [entry.location, entry.command]) String(path || '').split(/[\\/"]+/).forEach((part) => add(exact, part));
  }
  return { whole: [...whole], exact };
}

function belongs(folder, { whole, exact }) {
  const name = plain(folder);
  if (name.length < 3 || exact.has(name)) return true;
  return whole.some((known) => (name.length >= 4 && known.includes(name)) || (known.length >= 4 && name.includes(known)));
}

const lastChange = (tree) => tree.files.reduce((latest, file) => Math.max(latest, file.mtimeMs, file.birthtimeMs), 0);

/**
 * Folders in AppData that no installed program claims and that have not changed for months.
 * This is a guess: nothing is marked, and what is chosen goes to the Recycle Bin.
 */
export function createLeftovers({
  areas = leftoverAreas(), installed = readInstalled, folders = programFolders,
  bin = windowsBin(), trash = createTrash({ bin }), now = Date.now, maxMilliseconds = 40000,
} = {}) {
  let current = null;
  for (const area of areas) trash.register('leftover:' + area.id, { root: area.path, within: area.within });

  const isStale = (days) => (stat) => Math.max(stat.mtimeMs, stat.birthtimeMs) <= now() - days * day;

  /** Measures one folder; null unless every file in it was read and all are old. */
  async function inspect(root, name, days, deadline, signal) {
    const tree = await buildTree(join(root, name), name, { maxEntries: filesPerFolder, deadline, signal });
    const files = tree.files;
    if (tree.partial || tree.links || !files.length || lastChange(tree) > now() - days * day) return null;
    if (files.some((file) => keepsData.test(file.relative))) return null;
    return files;
  }

  async function candidates(area, names, days, deadline, signal) {
    const root = await resolveRoot({ root: area.path, within: area.within });
    if (!root) return { found: [], skipped: 1 };
    const found = [];
    let skipped = 0;
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || /[. ]$/.test(entry.name)) continue;
      if (protectedName.test(plain(entry.name)) || belongs(entry.name, names)) continue;
      if (Date.now() >= deadline || signal?.aborted) {
        skipped += 1;
        continue;
      }
      sample('work', () => 'conferindo ' + area.label + '\\' + entry.name);
      try {
        const files = await inspect(root, entry.name, days, deadline, signal);
        if (files) {
          found.push({ id: randomUUID(), area, root, name: entry.name, files });
          note('work', 'candidata: ' + entry.name + ' · ' + size(total(files)));
        }
      } catch {
        skipped += 1;
      }
    }
    return { found, skipped };
  }

  const total = (files) => files.reduce((sum, file) => sum + file.bytes, 0);

  async function find({ days = defaultAge } = {}, { signal } = {}) {
    if (!ages.includes(days)) throw new RequestError('Filtro indisponível.');
    let entries;
    try {
      entries = await installed();
    } catch {
      throw new RequestError('Não foi possível ler os programas instalados. Sem essa lista, nada é apontado como resto.', 422);
    }
    note('work', 'programas na lista do Windows: ' + entries.length);
    const names = installedNames(entries, await folders());
    const deadline = Date.now() + maxMilliseconds;
    const results = [];
    for (const area of areas) results.push(await candidates(area, names, days, deadline, signal));
    const found = results.flatMap((result) => result.found).sort((a, b) => total(b.files) - total(a.files)).slice(0, shownFolders);
    note('work', 'busca terminada · pastas apontadas: ' + found.length);
    totals('work', '');
    current = { id: randomUUID(), days, folders: new Map(found.map((folder) => [folder.id, folder])) };
    return {
      scanId: current.id,
      days,
      partial: Boolean(signal?.aborted) || results.some((result) => result.skipped > 0),
      cancelled: Boolean(signal?.aborted),
      folders: found.map((folder) => ({
        id: folder.id, name: folder.name, area: folder.area.label, path: join(folder.root, folder.name),
        bytes: total(folder.files), files: folder.files.length,
        since: new Date(folder.files.reduce((latest, file) => Math.max(latest, file.mtimeMs, file.birthtimeMs), 0)).toISOString(),
        sample: [...folder.files].sort((a, b) => b.bytes - a.bytes).slice(0, shownFiles).map((file) => file.relative),
      })),
    };
  }

  /** A folder that changed since the search is left whole. */
  async function checkFolder(folder, days) {
    const rule = { root: folder.area.path, within: folder.area.within };
    const fresh = await inspect(folder.root, folder.name, days, Date.now() + maxMilliseconds).catch(() => null);
    const same = fresh && fresh.length === folder.files.length && total(fresh) === total(folder.files);
    const checked = [];
    for (const file of folder.files) {
      const item = { ...file, relative: join(folder.name, file.relative) };
      checked.push({ file: item, reason: same ? await revalidate(rule, folder.root, item, now(), isStale(days)) : 'changed' });
    }
    return checked;
  }

  async function remove({ scanId, folderIds } = {}) {
    if (!current || current.id !== scanId) throw new RequestError('A busca não está mais disponível. Procure novamente.', 409);
    const valid = Array.isArray(folderIds) && folderIds.length > 0 && new Set(folderIds).size === folderIds.length &&
      folderIds.every((id) => current.folders.has(id));
    if (!valid) throw new RequestError('A seleção não corresponde à busca.');
    const chosen = folderIds.map((id) => current.folders.get(id));
    const { days } = current;
    current = null;
    const result = { moved: 0, movedBytes: 0, skipped: [], historySaved: true };
    for (const area of areas) {
      const mine = chosen.filter((folder) => folder.area === area);
      if (!mine.length) continue;
      const checked = [];
      for (const folder of mine) checked.push(...await checkFolder(folder, days));
      const sent = await sendChecked(checked, { root: mine[0].root, key: 'leftover:' + area.id, label: 'Restos · ' + area.label, bin, trash });
      result.moved += sent.moved.length;
      result.movedBytes += sent.movedBytes;
      result.skipped.push(...sent.skipped);
      result.historySaved = result.historySaved && sent.historySaved;
    }
    return { ...result, skipped: result.skipped.slice(0, 200), skippedCount: result.skipped.length };
  }

  return { find, remove };
}
