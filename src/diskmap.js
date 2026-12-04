import { randomUUID } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { mapRoots } from './areas.js';
import { closedFolders, driveRoots, listDrives } from './drives.js';
import { removeCopies } from './copies.js';
import { findDuplicates, outsidePrograms } from './duplicates.js';
import { ambiguousPath, resolveRoot, samePath } from './eligibility.js';
import { RequestError } from './errors.js';
import { openInExplorer } from './explorer.js';
import { findLarge, removeFiles } from './large.js';
import { windowsBin } from './recycle.js';
import { createTrash } from './trash.js';
import { buildTree } from './tree.js';

const shownFolders = 40;
const shownCopies = 20;
const expired = () => new RequestError('O mapa não está mais disponível. Mapeie novamente.', 409);
const smallestLarge = 1024 * 1024;

export function createDiskMap({
  roots = [...mapRoots(), ...driveRoots()], drives = listDrives, open = openInExplorer, maxEntries = 300000, maxMilliseconds = 25000, driveMilliseconds = 90000,
  bin = windowsBin(), trash = createTrash({ bin }),
  minDuplicateBytes = 1024 * 1024, maxDuplicateBytes = 8 * 1024 ** 3, duplicateMilliseconds = 45000,
  minLargeBytes = smallestLarge, now = Date.now,
} = {}) {
  let current = null;
  for (const area of roots) trash.register('map:' + area.id, { root: area.path, within: area.within });

  const asRule = (area) => ({ root: area.path, within: area.within });

  function present(node) {
    const { tree, id: scanId } = current;
    const folders = [...node.folders].sort((first, second) => second.bytes - first.bytes);
    return {
      scanId,
      id: node.id,
      parentId: node.parent?.id ?? null,
      name: node.name,
      path: node.relative,
      bytes: node.bytes,
      files: node.files,
      links: tree.links,
      skipped: tree.skipped,
      partial: tree.partial,
      cancelled: tree.cancelled,
      folders: folders.slice(0, shownFolders)
        .map(({ id, name, bytes, files }) => ({ id, name, bytes, files })),
      otherFolders: Math.max(0, folders.length - shownFolders),
      largestFiles: node.largest.map(({ id, name, bytes }) => ({ id, name, bytes })),
    };
  }

  async function scan({ rootId } = {}, { signal } = {}) {
    const area = roots.find((candidate) => candidate.id === rootId);
    if (!area) throw new RequestError('Área indisponível.', 404);
    const path = await resolveRoot(asRule(area));
    if (!path) throw new RequestError('A pasta não existe ou foi redirecionada.', 422);
    current = null;
    const tree = await buildTree(path, area.label, {
      maxEntries, deadline: Date.now() + (area.drive ? driveMilliseconds : maxMilliseconds), skipTop: area.drive ? closedFolders : undefined, signal,
    });
    const items = new Map();
    for (const folder of tree.folders) items.set(folder.id, { entry: folder, folder: true });
    for (const file of tree.files) items.set(file.id, { entry: file, folder: false });
    current = { id: randomUUID(), area, tree, items };
    return present(tree.root);
  }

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
    const { entry, folder } = lookup(itemId);
    const { area, tree } = current;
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
  const searchable = () => (current.area.drive ? outsidePrograms(current.tree) : current.tree);

  /** Other drives plugged into this computer right now. */
  async function areas() {
    const present = await drives().catch(() => []);
    const known = new Set(roots.map((area) => area.id));
    return { drives: present.filter((drive) => known.has(drive.id)).map(({ id, letter, removable, free }) => ({ id, letter, removable, free })) };
  }

  async function duplicates({ scanId } = {}, { signal } = {}) {
    if (!current || current.id !== scanId) throw expired();
    const result = await findDuplicates(searchable(), {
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

  /** Where a search result may be moved from: the same folder that was mapped. */
  async function target(scanId, found) {
    if (!current || current.id !== scanId || !current[found]) {
      throw new RequestError('A busca não está mais disponível. Procure novamente.', 409);
    }
    const { area, tree } = current;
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
    const found = findLarge(searchable(), { minimumBytes, minimumAgeDays, smallest: minLargeBytes, now: now() });
    current.large = found.files;
    return { partial: current.tree.partial, ...found.summary };
  }

  async function removeLarge({ scanId, itemIds } = {}) {
    const destination = await target(scanId, 'large');
    const result = await removeFiles({ files: current.large, itemIds, rule: asRule(current.area), ...destination });
    current.copies = null;
    current.large = null;
    return result;
  }

  return { areas, scan, view, reveal, duplicates, remove, large, removeLarge };
}
