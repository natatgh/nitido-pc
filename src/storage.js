import { lstat, opendir, statfs } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { homedir, tmpdir } from 'node:os';

export const areas = Object.freeze({
  temp: { label: 'Temporários', path: tmpdir, candidate: true },
  downloads: { label: 'Downloads', path: () => join(homedir(), 'Downloads') },
});

const ageInDays = 7;
const oldEnough = ageInDays * 24 * 60 * 60 * 1000;

export async function volumeUsage(home = homedir()) {
  const drive = parse(home).root || home;
  try {
    const { blocks, bsize, bavail } = await statfs(drive);
    const totalBytes = blocks * bsize;
    const freeBytes = bavail * bsize;
    return { drive, totalBytes, freeBytes };
  } catch {
    return null;
  }
}

/**
 * Follow only real directories. Measure logical file lengths, not physical
 * blocks. The root is supplied by the registered area, never by the browser.
 */
export async function scanArea(area, options = {}) {
  const { maxEntries = 12000, maxMilliseconds = 6500, now = Date.now() } = options;
  const root = area.path();
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('Pasta indisponível para varredura.');
  }

  const queue = [{ path: root, relative: '' }];
  const largest = [];
  const oldestAllowed = now - oldEnough;
  const deadline = Date.now() + maxMilliseconds;
  const result = {
    area: area.label,
    files: 0,
    bytes: 0,
    skipped: 0,
    links: 0,
    candidateFiles: 0,
    candidateBytes: 0,
    minimumCandidateAgeDays: area.candidate ? ageInDays : null,
    partial: false,
    largest,
  };
  let seen = 0;

  scan: while (queue.length) {
    const current = queue.pop();
    if (seen >= maxEntries || Date.now() >= deadline) {
      result.partial = true;
      break;
    }

    try {
      const currentStat = await lstat(current.path);
      if (!currentStat.isDirectory() || currentStat.isSymbolicLink()) {
        result.links += 1;
        continue;
      }
      const directory = await opendir(current.path);
      for await (const entry of directory) {
        if (seen >= maxEntries || Date.now() >= deadline) {
          result.partial = true;
          break scan;
        }
        seen += 1;

        const path = join(current.path, entry.name);
        const relative = join(current.relative, entry.name);
        try {
          const stat = await lstat(path);
          if (stat.isSymbolicLink()) {
            result.links += 1;
          } else if (stat.isDirectory()) {
            queue.push({ path, relative });
          } else if (stat.isFile()) {
            result.files += 1;
            result.bytes += stat.size;
            const candidate = Boolean(area.candidate && stat.mtimeMs <= oldestAllowed);
            if (candidate) {
              result.candidateFiles += 1;
              result.candidateBytes += stat.size;
            }
            if (largest.length < 8 || stat.size > largest.at(-1).bytes) {
              largest.push({ relative, bytes: stat.size, candidate });
              largest.sort((first, second) => second.bytes - first.bytes);
              if (largest.length > 8) largest.pop();
            }
          } else {
            result.skipped += 1;
          }
        } catch {
          result.skipped += 1;
        }
      }
    } catch {
      result.skipped += 1;
    }
  }

  if (result.skipped) result.partial = true;
  return result;
}
