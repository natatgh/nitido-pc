import { lstat, opendir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { count, sample } from './progress.js';

export const minimumAgeDays = 7;
const minimumAge = minimumAgeDays * 24 * 60 * 60 * 1000;

const comparable = (path) => (process.platform === 'win32' ? path.toLowerCase() : path);
/** Windows trims trailing dots and spaces, so such a path can point at a sibling. */
export const ambiguousPath = (path) => path.split(/[\\/]/).some((part) => /[. ]$/.test(part) && part !== '.' && part !== '..');

export const samePath = (first, second) => comparable(first) === comparable(second);

function isInside(parent, child) {
  const path = relative(parent, child);
  return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

const isOld = (stat, now) => Math.max(stat.mtimeMs, stat.birthtimeMs) <= now - minimumAge;

/** Returns the real path of a rule root, or null when it is missing or redirected. */
export async function resolveRoot(rule) {
  try {
    const path = rule.root();
    const stat = await lstat(path);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    const real = await realpath(path);
    if (rule.within) {
      // The folder must sit exactly where expected below the profile.
      const parent = rule.within();
      const expected = join(await realpath(parent), relative(parent, path));
      if (!isInside(parent, path) || !samePath(real, expected)) return null;
    }
    return real;
  } catch {
    return null;
  }
}

/** Why a file seen in the area is not offered. */
function leftReason(stat, now) {
  if (stat.nlink !== 1) return 'shared';
  return isOld(stat, now) ? null : 'recent';
}

export async function listEligible(root, { now, maxEntries, deadline, signal }) {
  const found = [];
  const left = { recent: 0, links: 0, shared: 0, names: 0, unreadable: 0 };
  const queue = [''];
  let seen = 0;
  let partial = false;

  while (queue.length && !partial) {
    if (signal?.aborted) {
      partial = true;
      break;
    }
    const folder = queue.pop();
    sample('work', () => 'lendo ' + join(basename(root), folder), () => count(found.length) + ' elegíveis nesta área');
    try {
      for await (const entry of await opendir(join(root, folder))) {
        if (seen >= maxEntries || Date.now() >= deadline || signal?.aborted) {
          partial = true;
          break;
        }
        seen += 1;
        // Windows trims trailing dots and spaces, so such names can point at a sibling.
        if (/[. ]$/.test(entry.name)) {
          left.names += 1;
          continue;
        }
        const name = join(folder, entry.name);
        try {
          const stat = await lstat(join(root, name));
          if (stat.isSymbolicLink()) left.links += 1;
          else if (stat.isDirectory()) queue.push(name);
          else if (stat.isFile()) {
            const reason = leftReason(stat, now);
            if (reason) left[reason] += 1;
            else found.push({ relative: name, bytes: stat.size, mtimeMs: stat.mtimeMs, ino: stat.ino });
          }
        } catch {
          left.unreadable += 1;
          partial = true;
        }
      }
    } catch {
      left.unreadable += 1;
      partial = true;
    }
  }
  return { found, partial, left };
}

/** True when the nearest existing ancestor of a path is a real folder inside the root. */
export async function hasPlainParents(root, path) {
  for (let folder = dirname(path); samePath(folder, root) || isInside(root, folder); folder = dirname(folder)) {
    try {
      const stat = await lstat(folder);
      return stat.isDirectory() && !stat.isSymbolicLink() && samePath(await realpath(folder), folder);
    } catch (error) {
      if (error.code !== 'ENOENT') return false;
    }
  }
  return false;
}

/** Checks a planned file again, right before acting. Returns a reason to skip, or null. */
export async function revalidate(rule, plannedRoot, item, now, stillEligible = isOld) {
  const root = await resolveRoot(rule);
  if (!root || !samePath(root, plannedRoot)) return 'redirected';
  const path = join(root, item.relative);
  if (!isInside(root, path)) return 'outside';
  try {
    const stat = await lstat(path);
    if (stat.isSymbolicLink() || !samePath(await realpath(path), path)) return 'redirected';
    const unchanged = stat.isFile() && stat.nlink === 1 && stat.size === item.bytes &&
      stat.mtimeMs === item.mtimeMs && stat.ino === item.ino;
    return unchanged && stillEligible(stat, now) ? null : 'changed';
  } catch {
    return 'missing';
  }
}
