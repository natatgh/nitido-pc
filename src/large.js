import { personalFile } from './duplicates.js';
import { revalidate } from './eligibility.js';
import { RequestError } from './errors.js';
import { count, note, totals } from './progress.js';
import { sendChecked } from './send.js';

const listed = 200;
const day = 24 * 60 * 60 * 1000;
const longestAgeDays = 36500;

/** A file counts from its last change or from when it arrived here, whichever is later. */
const since = (file) => Math.max(file.mtimeMs, file.birthtimeMs);

/** The user's own files above a size and without changes for a while, largest first. */
export function findLarge(tree, { minimumBytes, minimumAgeDays, smallest, now }) {
  const valid = Number.isSafeInteger(minimumBytes) && minimumBytes >= smallest &&
    Number.isSafeInteger(minimumAgeDays) && minimumAgeDays >= 0 && minimumAgeDays <= longestAgeDays;
  if (!valid) throw new RequestError('Filtro indisponível.');
  const limit = minimumAgeDays ? now - minimumAgeDays * day : Infinity;
  const found = tree.files.filter((file) => personalFile(file, minimumBytes) && since(file) <= limit)
    .sort((first, second) => second.bytes - first.bytes);
  note('work', count(found.length) + ' passam no filtro de tamanho e idade');
  totals('work', '');
  const files = found.slice(0, listed);
  return {
    files,
    summary: {
      totalFiles: found.length,
      totalBytes: found.reduce((total, file) => total + file.bytes, 0),
      files: files.map((file) => ({
        id: file.id, path: file.relative, bytes: file.bytes, since: new Date(since(file)).toISOString(),
      })),
    },
  };
}

/** Sends chosen files to the Recycle Bin, skipping any that changed since the search. */
export async function removeFiles({ files, itemIds, rule, ...target }) {
  const known = new Map(files.map((file) => [file.id, file]));
  const valid = Array.isArray(itemIds) && itemIds.length > 0 &&
    new Set(itemIds).size === itemIds.length && itemIds.every((id) => known.has(id));
  if (!valid) throw new RequestError('A seleção não corresponde à busca.');
  const checked = [];
  for (const id of itemIds) {
    const file = known.get(id);
    checked.push({ file, reason: await revalidate(rule, target.root, file, Date.now(), () => true) });
  }
  return sendChecked(checked, target);
}
