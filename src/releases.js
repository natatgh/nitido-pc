/**
 * New versions of Nítido PC and the notes shown after an update. GitHub is only asked when the
 * person presses the button, or on opening after they have agreed to it.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RequestError } from './errors.js';
import { notes as shippedNotes } from './notes.js';
import { rehearsing } from './rehearsal.js';
import { createSelfUpdater } from './self-update.js';

const repository = 'natatgh/nitido-pc';
const listUrl = 'https://api.github.com/repos/' + repository + '/releases?per_page=30';
const pageUrl = 'https://github.com/' + repository + '/releases';
const patience = 10000;
const versionShape = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:-beta\.(\d{1,4}))?$/;

/** A stable version comes after every beta of the same number. */
function parts(version) {
  const match = typeof version === 'string' ? versionShape.exec(version) : null;
  return match ? [match[1], match[2], match[3], match[4] ?? Infinity].map(Number) : null;
}

function compare(first, second) {
  const [a, b] = [parts(first), parts(second)];
  const at = a.findIndex((value, index) => value !== b[index]);
  return at < 0 ? 0 : Math.sign(a[at] - b[at]);
}

const isBeta = (version) => version.includes('-');

/** The highest published version above the installed one. Betas are only offered to betas. */
export function newestAfter(list, current) {
  const versions = list
    .filter((item) => item && item.draft === false && typeof item.tag_name === 'string' && item.tag_name.startsWith('v'))
    .map((item) => item.tag_name.slice(1))
    .filter((version) => parts(version) && compare(version, current) > 0 && (isBeta(current) || !isBeta(version)));
  return versions.sort(compare).at(-1) ?? null;
}

async function packageVersion() {
  return JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
}

/** Written by the installer when it replaces another version. */
async function replacedVersion() {
  try {
    return JSON.parse(await readFile(new URL('../anterior.json', import.meta.url), 'utf8')).version;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Opens a page in the default browser. No command line is interpreted. */
async function openPage(url) {
  if (rehearsing()) return;
  if (process.platform !== 'win32') throw new RequestError('Abra no navegador: ' + url);
  const child = spawn(join(process.env.SystemRoot, 'explorer.exe'), [url], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
}

export function createReleases({
  store, current, previous = replacedVersion, notes = shippedNotes, fetcher = fetch, open = openPage,
  updater = createSelfUpdater(),
}) {
  let found = null;
  let release = null;
  const installed = async () => current ?? packageVersion();

  // Only preferences live in this file: if it cannot be read, the app asks again.
  const preferences = () => store.load().catch(() => ({}));
  const remember = async (change) => store.save({ ...await preferences(), ...change });
  const choice = (saved) => (typeof saved.auto === 'boolean' ? saved.auto : null);

  /** Notes of the versions that arrived since the person last saw them. */
  async function unseen(saved, version) {
    const from = saved.seen ?? await previous();
    const entries = parts(from) && compare(from, version) < 0
      ? notes.filter((entry) => compare(entry.version, from) > 0 && compare(entry.version, version) <= 0) : [];
    if (entries.length) return { from, entries };
    // A first install has nothing to tell; from here on, updates do.
    if (saved.seen !== version) await remember({ seen: version });
    return null;
  }

  async function read() {
    const version = await installed();
    const saved = await preferences();
    return {
      current: version, auto: choice(saved), autoUpdate: saved.autoUpdate === true,
      canInstall: await updater.available(), updateError: await updater.failure?.(found) ?? null,
      found, news: await unseen(saved, version),
    };
  }

  async function ask() {
    try {
      const response = await fetcher(listUrl, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'nitido-pc' },
        redirect: 'error',
        signal: AbortSignal.timeout(patience),
      });
      const list = response.ok ? await response.json() : null;
      if (Array.isArray(list)) return list;
    } catch {
      // Reported below with the same message as an unusable answer.
    }
    throw new RequestError('Não foi possível consultar o GitHub agora. Tente de novo mais tarde.', 502);
  }

  return {
    read,
    async choose({ auto, autoUpdate } = {}) {
      if ((auto === undefined && autoUpdate === undefined) ||
        (auto !== undefined && typeof auto !== 'boolean') || (autoUpdate !== undefined && typeof autoUpdate !== 'boolean')) {
        throw new RequestError('Escolha sim ou não.');
      }
      const change = {};
      if (auto !== undefined) change.auto = auto;
      if (autoUpdate !== undefined) change.autoUpdate = autoUpdate;
      if (autoUpdate === true) change.auto = true;
      if (auto === false) change.autoUpdate = false;
      await remember(change);
      return read();
    },
    async check({ automatic } = {}) {
      if (automatic && choice(await preferences()) !== true) return read();
      const list = await ask();
      found = newestAfter(list, await installed());
      release = list.find((item) => item?.tag_name === 'v' + found && item.draft === false) ?? null;
      return read();
    },
    async install({ automatic = false } = {}) {
      if (automatic !== true && automatic !== false) throw new RequestError('Pedido de atualização inválido.');
      const saved = await preferences();
      if (automatic && (saved.auto !== true || saved.autoUpdate !== true)) {
        throw new RequestError('Ative a atualização automática primeiro.', 403);
      }
      if (!found || !release) throw new RequestError('Procure uma versão nova primeiro.', 404);
      if (automatic && await updater.failure?.(found)) {
        throw new RequestError('A última tentativa falhou. Confira a mensagem e tente pelo botão Atualizar agora.', 409);
      }
      return updater.install(release, found);
    },
    /** The notes of the installed version, to read them again. */
    async notes() {
      const version = await installed();
      return { current: version, entries: notes.filter((entry) => entry.version === version) };
    },
    async seen() {
      await remember({ seen: await installed() });
      return { ok: true };
    },
    async open() {
      if (!found) throw new RequestError('Procure uma versão nova primeiro.', 404);
      await open(pageUrl + '/tag/v' + found);
      return { ok: true };
    },
    async changes() {
      await open(pageUrl);
      return { ok: true };
    },
  };
}
