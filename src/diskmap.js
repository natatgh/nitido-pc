import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { allId, allLabel, measureAll } from './alldisks.js';
import { mapRoots } from './areas.js';
import { closedFolders, driveRoots, listDrives } from './drives.js';
import { removeCopies } from './copies.js';
import { findDuplicates, outsidePrograms } from './duplicates.js';
import { ambiguousPath, resolveRoot, samePath } from './eligibility.js';
import { RequestError } from './errors.js';
import { openInExplorer } from './explorer.js';
import { findLarge, removeAcross, removeFiles } from './large.js';
import { windowsBin } from './recycle.js';
import { createTrash } from './trash.js';
import { buildTree } from './tree.js';

const shownFolders = 40;
const shownCopies = 20;
const expired = () => new RequestError('O mapa não está mais disponível. Mapeie novamente.', 409);
const smallestLarge = 1024 * 1024;

export function createDiskMap({
  roots = [...mapRoots(), ...driveRoots()], drives = listDrives, open = openInExplorer, maxEntries = 300000, maxMilliseconds = 25000, driveMilliseconds = 90000,
  // Under the five minutes a page waits for an answer, however many drives there are.
  allMilliseconds = 240000,
  bin = windowsBin(), trash = createTrash({ bin }),
  minDuplicateBytes = 1024 * 1024, maxDuplicateBytes = 8 * 1024 ** 3, duplicateMilliseconds = 45000,
  minLargeBytes = smallestLarge, now = Date.now,
} = {}) {
  let current = null;
  for (const area of roots) trash.register('map:' + area.id, { root: area.path, within: area.within });

  const asRule = (area) => ({ root: area.path, within: area.within });

  function present(node) {
    const { id: scanId, whole, summary } = current;
    const { part } = current.items.get(node.id);
    // The top of each disk sits below the entry that joins them.
    const parentId = node.parent?.id ?? (whole && part ? whole.root.id : null);
    const path = whole && node.relative ? part.label + ' · ' + node.relative : node.relative;
    const folders = [...node.folders].sort((first, second) => second.bytes - first.bytes);
    return {
      scanId,
      id: node.id,
      parentId,
      name: node.name,
      path,
      bytes: node.bytes,
      files: node.files,
      ...summary,
      parts: whole?.report,
      folders: folders.slice(0, shownFolders)
        .map(({ id, name, bytes, files }) => ({ id, name, bytes, files })),
      otherFolders: Math.max(0, folders.length - shownFolders),
      largestFiles: node.largest.map(({ id, name, bytes }) => ({ id, name, bytes })),
    };
  }

  /** The tree of one area, or null when its folder is missing or redirected. */
  async function measure(area, label, deadline, signal) {
    const path = await resolveRoot(asRule(area));
    return path && buildTree(path, label, { maxEntries, deadline, skipTop: area.drive ? closedFolders : undefined, signal });
  }

  function index(parts, whole) {
    const items = new Map(whole ? [[whole.root.id, { entry: whole.root, folder: true, part: null }]] : []);
    for (const part of parts) {
      for (const folder of part.tree.folders) items.set(folder.id, { entry: folder, folder: true, part });
      for (const file of part.tree.files) items.set(file.id, { entry: file, folder: false, part });
    }
    return items;
  }

  async function scanOne(rootId, signal) {
    const area = roots.find((candidate) => candidate.id === rootId);
    if (!area) throw new RequestError('Área indisponível.', 404);
    current = null;
    const deadline = Date.now() + (area.drive ? driveMilliseconds : maxMilliseconds);
    const tree = await measure(area, area.label, deadline, signal);
    if (!tree) throw new RequestError('A pasta não existe ou foi redirecionada.', 422);
    const { links, skipped, partial, cancelled } = tree;
    const parts = [{ area, label: area.label, tree }];
    current = { id: randomUUID(), parts, whole: null, summary: { links, skipped, partial, cancelled }, items: index(parts) };
    return present(tree.root);
  }

  async function scanAll(signal) {
    current = null;
    const whole = await measureAll({
      roots, drives, totalMilliseconds: allMilliseconds, partMilliseconds: driveMilliseconds, signal,
      measure: (area, label, deadline) => measure(area, label, deadline, signal),
    });
    current = { id: randomUUID(), parts: whole.parts, whole, summary: whole.summary, items: index(whole.parts, whole) };
    return present(whole.root);
  }

  const scan = ({ rootId } = {}, { signal } = {}) => (rootId === allId ? scanAll(signal) : scanOne(rootId, signal));

  function lookup(id) {
    const item = current?.items.get(id);
    if (!item) throw expired();
    return item;
  }

  async function view({ nodeId } = {}) {
    const item = lookup(nodeId);
    if (!item.folder) throw new RequestError('O item não é uma pasta.');
    return present(item.entry);
  }

  async function reveal({ itemId } = {}) {
    const { entry, folder, part } = lookup(itemId);
    if (!part) throw new RequestError('Escolha uma pasta dentro de um dos discos.');
    const { area, tree } = part;
    const root = await resolveRoot(asRule(area));
    const path = join(tree.path, entry.relative);
    if (ambiguousPath(entry.relative)) {
      throw new RequestError('Este nome termina em ponto ou espaço e não pode ser aberto com segurança.', 422);
    }
    const stat = root && await lstat(path).catch(() => null);
    const intact = stat && !stat.isSymbolicLink() && stat.isDirectory() === folder &&
      samePath(root, tree.path) && samePath(await realpath(path), path);
    if (!intact) throw new RequestError('O item mudou ou saiu do lugar. Mapeie novamente.', 409);
    await open({ path, folder });
    return { opened: true };
  }

  /** What copy and large file searches may offer: on whole drives, nothing inside programs. */
  const searchable = ({ area, tree }) => (area.drive ? outsidePrograms(tree) : tree);

  /** Other drives plugged into this computer right now. */
  async function areas() {
    const present = await drives().catch(() => []);
    const known = new Set(roots.map((area) => area.id));
    return { drives: present.filter((drive) => known.has(drive.id)).map(({ id, letter, removable, free, total }) => ({ id, letter, removable, free, total })) };
  }

  async function duplicates({ scanId } = {}, { signal } = {}) {
    if (!current || current.id !== scanId) throw expired();
    if (current.whole) throw new RequestError('A busca de cópias olha uma área por vez.', 422);
    const result = await findDuplicates(searchable(current.parts[0]), {
      minimumBytes: minDuplicateBytes, maxBytes: maxDuplicateBytes, maxMilliseconds: duplicateMilliseconds, signal,
    });
    current.copies = result.groups.map((group) => group.files);
    return {
      partial: result.partial,
      cancelled: result.cancelled,
      minimumBytes: minDuplicateBytes,
      extraBytes: result.groups.reduce((total, group) => total + group.extraBytes, 0),
      groups: result.groups.map((group) => ({
        bytes: group.files[0].bytes,
        extraBytes: group.extraBytes,
        omittedFiles: Math.max(0, group.files.length - shownCopies),
        files: group.files.slice(0, shownCopies).map((file) => ({ id: file.id, path: file.relative })),
      })),
    };
  }

  function searched(scanId, found) {
    if (!current || current.id !== scanId || !current[found]) {
      throw new RequestError('A busca não está mais disponível. Procure novamente.', 409);
    }
  }

  /** Where a search result may be moved from: the same folder that was mapped. */
  async function target(scanId, found) {
    searched(scanId, found);
    const [{ area, tree }] = current.parts;
    const root = await resolveRoot(asRule(area));
    if (!root || !samePath(root, tree.path)) throw new RequestError('A pasta mudou. Procure novamente.', 409);
    return { root, key: 'map:' + area.id, label: area.label, bin, trash };
  }

  async function remove({ scanId, itemIds } = {}) {
    const destination = await target(scanId, 'copies');
    const result = await removeCopies({ groups: current.copies, itemIds, ...destination });
    current.copies = null;
    current.large = null;
    return result;
  }

  async function large({ scanId, minimumBytes, minimumAgeDays } = {}) {
    if (!current || current.id !== scanId) throw expired();
    const candidates = { files: current.parts.flatMap((part) => searchable(part).files) };
    const found = findLarge(candidates, { minimumBytes, minimumAgeDays, smallest: minLargeBytes, now: now() });
    current.large = found.files;
    const { partial } = current.summary;
    if (!current.whole) return { partial, ...found.summary };
    return { partial, parts: current.whole.report, ...found.summary, files: found.summary.files.map(located) };
  }

  const fullPath = (file) => join(current.items.get(file.id).part.tree.path, file.relative ?? file.path);

  /** With several disks listed together, each file says where it is and whether its disk has a bin. */
  const located = (file) => ({
    ...file, path: fullPath(file), removable: current.items.get(file.id).part.removable || undefined,
  });

  const removeFromAll = (itemIds) => removeAcross({
    itemIds,
    sources: current.parts.map(({ area, tree }) => ({
      files: current.large.filter((file) => current.items.get(file.id).part.tree === tree),
      rule: asRule(area),
      plannedRoot: tree.path,
      target: { key: 'map:' + area.id, label: allLabel, bin, trash, nameOf: fullPath },
    })),
  });

  async function removeLarge({ scanId, itemIds } = {}) {
    searched(scanId, 'large');
    const result = current.whole ? await removeFromAll(itemIds) : await removeFiles({
      files: current.large, itemIds, rule: asRule(current.parts[0].area), ...await target(scanId, 'large'),
    });
    current.copies = null;
    current.large = null;
    return result;
  }

  return { areas, scan, view, reveal, duplicates, remove, large, removeLarge };
}
