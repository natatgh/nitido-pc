import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { ambiguousPath, samePath } from './eligibility.js';
import { count, note, sample, totals } from './progress.js';

const headBytes = 64 * 1024;
const maxGroups = 50;

/** Less space allocated than the size: possibly a cloud placeholder, sparse or compressed. */
const notFullyLocal = (file) => file.bytes > 4096 && file.blocks * 512 < file.bytes;

/**
 * Skips program data, cloud folders and files without local allocation:
 * reading a cloud placeholder would download it.
 */
export function personalFile(file, minimumBytes) {
  const parts = file.relative.toLowerCase().split(sep);
  const excluded = parts.slice(0, -1).some((part) => part === 'appdata' || part === 'node_modules' ||
    part.startsWith('onedrive') || part.startsWith('.'));
  return !excluded && !ambiguousPath(file.relative) && !notFullyLocal(file) && file.links === 1 && file.bytes >= minimumBytes;
}

const programFolder = /^(program files( \(x86\))?|programdata|windows|windowsapps|xboxgames|steamlibrary|steamapps|epic games|riot games)$/i;
const programFile = /\.(exe|dll)$/i;

/**
 * For whole drives, where games and programs live anywhere: leaves out every folder that holds a
 * program, and what is below it, besides the usual program folders. Loose files at the top stay.
 */
export function outsidePrograms(tree) {
  const holders = new Set(tree.files.filter((file) => programFile.test(file.name)).map((file) => dirname(file.relative))
    .filter((folder) => folder !== '.'));
  const inside = (file) => {
    // In a folder that was only partly listed, a program may simply not have shown up yet.
    if (dirname(file.relative) !== '.' && tree.incomplete?.has(dirname(file.relative))) return true;
    const parts = dirname(file.relative).split(sep);
    return parts[0] !== '.' && parts.some((part, index) => programFolder.test(part) || holders.has(parts.slice(0, index + 1).join(sep)));
  };
  return { ...tree, files: tree.files.filter((file) => !inside(file)) };
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const value = key(item);
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(item);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

export async function digest(path, file, limit, signal) {
  const stat = await lstat(path);
  // Checked again here: the file may have been moved to the cloud since the map was made.
  const unchanged = stat.isFile() && stat.size === file.bytes && stat.mtimeMs === file.mtimeMs &&
    !notFullyLocal({ bytes: stat.size, blocks: stat.blocks });
  if (!unchanged || !samePath(await realpath(path), path)) throw new Error('changed');
  const hash = createHash('sha256');
  const options = limit ? { start: 0, end: limit - 1, signal } : { signal };
  for await (const chunk of createReadStream(path, options)) hash.update(chunk);
  return hash.digest('hex');
}

async function splitByContent(root, group, limit, state) {
  const costOf = (file) => (limit ? Math.min(limit, file.bytes) : file.bytes);
  // Reading is only worthwhile when at least two files of the group fit in the budget.
  if (group.length < 2 || costOf(group[0]) * 2 > state.bytesLeft) {
    state.partial = true;
    return [];
  }
  const hashed = [];
  for (const file of group) {
    const cost = costOf(file);
    if (state.signal.aborted || state.bytesLeft < cost) {
      state.partial = true;
      continue;
    }
    sample('work', () => 'comparando ' + file.relative);
    try {
      hashed.push({ file, hash: await digest(join(root, file.relative), file, limit, state.signal) });
      state.bytesLeft -= cost;
    } catch {
      state.partial = true;
    }
  }
  return groupBy(hashed, (item) => item.hash).map((items) => items.map((item) => item.file));
}

/** Files with equal size, then equal beginning, then equal SHA-256 of the whole content. */
export async function findDuplicates(tree, { minimumBytes, maxBytes, maxMilliseconds, signal }) {
  const timeout = AbortSignal.timeout(maxMilliseconds);
  const state = { bytesLeft: maxBytes, partial: tree.partial, signal: signal ? AbortSignal.any([timeout, signal]) : timeout };
  const candidates = tree.files.filter((file) => personalFile(file, minimumBytes));
  const extra = (group) => group[0].bytes * (group.length - 1);
  // Cheapest groups first, so one huge group cannot use up the time and byte budgets.
  const weight = (group) => group[0].bytes * group.length;
  const sized = groupBy(candidates, (file) => file.bytes).sort((first, second) => weight(first) - weight(second));
  const confirmed = [];
  note('work', count(sized.reduce((total, group) => total + group.length, 0)) + ' têm outro do mesmo tamanho');
  for (const [index, group] of sized.entries()) {
    totals('work', 'grupo ' + (index + 1) + ' de ' + sized.length + ' · cópias confirmadas: ' + confirmed.length);
    for (const similar of await splitByContent(tree.path, group, headBytes, state)) {
      confirmed.push(...await splitByContent(tree.path, similar, 0, state));
    }
  }
  note('work', 'comparação terminada · grupos de cópias: ' + confirmed.length);
  totals('work', '');
  confirmed.sort((first, second) => extra(second) - extra(first));
  const groups = confirmed.slice(0, maxGroups).map((files) => ({ files, extraBytes: extra(files) }));
  return { groups, partial: state.partial || confirmed.length > maxGroups, cancelled: Boolean(signal?.aborted) };
}
