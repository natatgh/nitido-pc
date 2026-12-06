import { personalFile } from './duplicates.js';
import { resolveRoot, revalidate, samePath } from './eligibility.js';
import { RequestError } from './errors.js';
import { count, note, totals } from './progress.js';
import { sendGroups } from './send.js';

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

/** The chosen files, only if every id came from the search and none repeats. */
function selection(files, itemIds) {
  const known = new Map(files.map((file) => [file.id, file]));
  const valid = Array.isArray(itemIds) && itemIds.length > 0 &&
    new Set(itemIds).size === itemIds.length && itemIds.every((id) => known.has(id));
  if (!valid) throw new RequestError('A seleção não corresponde à busca.');
  return itemIds.map((id) => known.get(id));
}

/** Checks one source's chosen files against its own folder, which may be gone by now. */
async function checkSource({ files, rule, plannedRoot, target }) {
  const root = await resolveRoot(rule);
  const present = Boolean(root) && samePath(root, plannedRoot);
  const checked = [];
  for (const file of files) {
    checked.push({ file, reason: present ? await revalidate(rule, plannedRoot, file, Date.now(), () => true) : 'unavailable' });
  }
  return { checked, target: { ...target, root: plannedRoot } };
}

/** Sends chosen files to the Recycle Bin, skipping any that changed since the search. */
export async function removeFiles({ files, itemIds, rule, ...target }) {
  const checked = [];
  for (const file of selection(files, itemIds)) {
    checked.push({ file, reason: await revalidate(rule, target.root, file, Date.now(), () => true) });
  }
  return sendGroups([{ checked, target }]);
}

/**
 * The same for files from several folders, as one cleanup. Each source is
 * { files, rule, plannedRoot, target }, and each file is checked against its own source.
 */
export async function removeAcross({ sources, itemIds }) {
  const chosen = new Set(selection(sources.flatMap((source) => source.files), itemIds));
  const groups = [];
  for (const source of sources) {
    const files = source.files.filter((file) => chosen.has(file));
    if (files.length) groups.push(await checkSource({ ...source, files }));
  }
  return sendGroups(groups);
}
