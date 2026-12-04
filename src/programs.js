import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { win32 } from 'node:path';
import { RequestError } from './errors.js';
import { iconPaths, readIcons, readShortcuts, withShortcut } from './icons.js';
import { launchUninstaller, readInstalled } from './installed.js';
import { begin, note } from './progress.js';

const minute = 60 * 1000;
const guid = /\{[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\}/i;
const shared = /redistributable|runtime|\.net|webview|driver|chipset|framework|sdk/i;

// lstat also sees the app aliases of Windows (winget, Python), which cannot be followed.
function isFile(path) {
  try {
    return !lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Turns the registered uninstall command into a program and its arguments. Only an existing
 * local program is accepted. Windows Installer products always go through msiexec /X.
 */
export function uninstallerOf(entry, { exists = isFile, env = process.env } = {}) {
  const command = (entry.command || '').replace(/%([^%]+)%/g, (whole, name) => env[name] ?? whole).trim();
  const product = guid.exec(entry.installer === '1' ? entry.id : '') ||
    (/msiexec(\.exe)?"?\s/i.test(command) ? guid.exec(command) : null);
  if (product) return { file: win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'msiexec.exe'), args: '/X' + product[0] };
  // Portable programs installed by winget register the bare command.
  const portable = /^winget(?:\.exe)?\s+uninstall\s+--product-code\s+([\w.+-]+)$/i.exec(command);
  if (portable) {
    const winget = win32.join(env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'winget.exe');
    return exists(winget) ? { file: winget, args: 'uninstall --product-code ' + portable[1] } : null;
  }
  const quoted = /^"([^"]+)"\s*(.*)$/s.exec(command);
  const splits = quoted ? [[quoted[1], quoted[2]]] : [...command.matchAll(/\.exe(?=\s|$)/gi)]
    .map((match) => [command.slice(0, match.index + 4), command.slice(match.index + 4).trim()]);
  const found = splits.find(([file]) => /^[a-z]:\\.*\.exe$/i.test(file) && exists(file));
  return found ? { file: found[0], args: found[1].trim() } : null;
}

// The panel does not offer to remove itself while it is running: Windows' own list does that.
const listed = (entry) => entry.id !== 'NitidoPC' && entry.system !== '1' && entry.locked !== '1' && !entry.parent &&
  !/update|hotfix/i.test(entry.release || '') && !/^KB\d+$/i.test(entry.id);
const identify = (entry) => createHash('sha256').update(entry.key + '\n' + entry.name).digest('hex').slice(0, 24);

function describe(entry) {
  const size = Number(entry.sizeKb);
  return {
    id: identify(entry), name: entry.name, publisher: entry.publisher || '', version: entry.version || '',
    bytes: size > 0 ? size * 1024 : null,
    shared: shared.test(entry.name),
  };
}

/** Installed programs, removed one at a time by their own uninstallers. */
export function createPrograms({ read = readInstalled, launch = launchUninstaller, exists = isFile, pictures = readIcons, shortcuts = readShortcuts } = {}) {
  let known = new Map();
  let job = null;
  let running = null;

  async function load() {
    const entries = (await read()).filter(listed);
    const found = entries.map((entry) => {
      const command = uninstallerOf(entry, { exists });
      return { ...describe(entry), command, paths: iconPaths(entry, { command }) };
    });
    return new Map(found.map((item) => [item.id, item]));
  }

  async function list() {
    known = await load();
    const items = [...known.values()]
      .map(({ command, paths, ...item }) => ({ ...item, removable: command !== null }))
      .sort((a, b) => (b.bytes || 0) - (a.bytes || 0) || a.name.localeCompare(b.name, 'pt-BR'));
    return { items, job, busy: running !== null };
  }

  async function remove(item) {
    begin('programs');
    note('programs', 'abrindo o desinstalador de ' + item.name);
    note('programs', 'aguardando você terminar na janela dele');
    const answer = await launch(item.command, { timeout: 60 * minute }).catch(() => ({ unknown: true }));
    note('programs', 'desinstalador fechado · conferindo a lista do Windows');
    const after = await load().catch(() => null);
    const gone = after !== null && !after.has(item.id);
    if (gone) job = { ...job, state: 'done', message: item.name + ' foi desinstalado.' };
    else if (answer.refused) job = { ...job, state: 'failed', message: 'O desinstalador não abriu (pedido recusado ou arquivo bloqueado).' };
    else job = { ...job, state: 'failed', message: item.name + ' continua instalado. A desinstalação foi cancelada, falhou ou pede para reiniciar.' };
    note('programs', job.message);
    running = null;
  }

  /** Opens the uninstaller of one listed program and follows it in the background. */
  async function uninstall({ id } = {}) {
    if (running) throw new RequestError('Termine a desinstalação aberta antes de começar outra.', 409);
    const item = known.get(id);
    if (!item?.command) throw new RequestError('Atualize a lista de programas.');
    job = { id, name: item.name, state: 'running', message: 'Siga a janela do desinstalador de ' + item.name + '.' };
    running = Promise.resolve().then(() => remove(item));
    return { started: true };
  }

  const settled = () => running || Promise.resolve();

  /** Pictures of the listed programs, asked apart so that the list shows up at once. */
  async function icons() {
    const links = await shortcuts();
    return { icons: await pictures([...known.values()].map(({ id, name, paths }) => ({ id, paths: withShortcut(paths, name, links) }))) };
  }

  return { list, icons, uninstall, settled };
}
