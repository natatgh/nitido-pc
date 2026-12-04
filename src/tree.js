import { randomUUID } from 'node:crypto';
import { lstat, opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { samePath } from './eligibility.js';
import { count, sample, size } from './progress.js';

const keptFiles = 20;

function folderNode(name, relative, parent) {
  return { id: randomUUID(), name, relative, parent, bytes: 0, files: 0, folders: [], largest: [] };
}

function keepLargest(node, file) {
  node.largest.push(file);
  node.largest.sort((first, second) => second.bytes - first.bytes);
  if (node.largest.length > keptFiles) node.largest.pop();
}

async function readFolder(tree, node, queue, limits) {
  const folder = join(tree.path, node.relative);
  // The folder may have been swapped for a link while it waited in the queue.
  const current = await lstat(folder);
  if (!current.isDirectory() || current.isSymbolicLink() || !samePath(await realpath(folder), folder)) {
    tree.skipped += 1;
    return;
  }
  for await (const entry of await opendir(folder)) {
    if (tree.seen >= limits.maxEntries || Date.now() >= limits.deadline || limits.signal?.aborted) {
      tree.partial = true;
      // What was not listed here may be exactly what protects the rest of the folder.
      tree.incomplete.add(node.relative || '.');
      return;
    }
    tree.seen += 1;
    if (!node.relative && limits.skipTop?.includes(entry.name.toLowerCase())) continue;
    const relative = join(node.relative, entry.name);
    try {
      const stat = await lstat(join(tree.path, relative));
      if (stat.isSymbolicLink()) tree.links += 1;
      else if (stat.isDirectory()) {
        const child = folderNode(entry.name, relative, node);
        node.folders.push(child);
        queue.push(child);
      } else if (stat.isFile()) {
        const file = {
          id: randomUUID(), name: entry.name, relative, bytes: stat.size,
          mtimeMs: stat.mtimeMs, birthtimeMs: stat.birthtimeMs, ino: stat.ino, links: stat.nlink, blocks: stat.blocks,
        };
        node.files += 1;
        node.bytes += stat.size;
        tree.bytes += stat.size;
        tree.files.push(file);
        keepLargest(node, file);
      }
    } catch {
      tree.skipped += 1;
    }
  }
}

/** Measures a folder tree, breadth first, without following links. */
export async function buildTree(path, label, limits) {
  const root = folderNode(label, '', null);
  const tree = { path, root, files: [], bytes: 0, seen: 0, links: 0, skipped: 0, partial: false, incomplete: new Set() };
  const folders = [root];
  for (let index = 0; index < folders.length && !tree.partial; index += 1) {
    if (limits.signal?.aborted) {
      tree.partial = true;
      break;
    }
    sample('work', () => 'lendo ' + (folders[index].relative || label),
      () => count(tree.files.length) + ' · ' + size(tree.bytes) + ' medidos');
    try {
      await readFolder(tree, folders[index], folders, limits);
    } catch {
      tree.skipped += 1;
    }
  }
  // Children always come after their parent, so a reverse pass adds the totals up.
  for (let index = folders.length - 1; index > 0; index -= 1) {
    const { parent, bytes, files } = folders[index];
    parent.bytes += bytes;
    parent.files += files;
  }
  return { ...tree, partial: tree.partial || tree.skipped > 0, cancelled: Boolean(limits.signal?.aborted), folders };
}
