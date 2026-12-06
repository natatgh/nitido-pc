import { randomUUID } from 'node:crypto';
import { RequestError } from './errors.js';
import { note } from './progress.js';

export const allId = 'all';
export const allLabel = 'Todos os discos';
const profileId = 'profile';

/**
 * What "all disks" covers: on the Windows drive only the profile, so system and program files are
 * never offered, and every other drive plugged in right now.
 */
async function areasOfAll(roots, drives) {
  const profile = roots.find((area) => area.id === profileId);
  if (!profile) throw new RequestError('Área indisponível.', 404);
  let present;
  try {
    present = await drives();
  } catch {
    throw new RequestError('Não foi possível listar os discos. Tente de novo.', 503);
  }
  const others = present.flatMap((drive) => {
    const area = roots.find((candidate) => candidate.id === drive.id);
    return area ? [{ area, label: area.label, removable: Boolean(drive.removable) }] : [];
  });
  return [{ area: profile, label: 'Seu perfil', removable: false }, ...others];
}

function joined(parts) {
  const trees = parts.map((part) => part.tree);
  const sum = (key) => trees.reduce((total, tree) => total + tree.root[key], 0);
  return {
    id: randomUUID(), name: allLabel, relative: '', parent: null, bytes: sum('bytes'), files: sum('files'),
    folders: trees.map((tree) => tree.root), largest: [],
  };
}

/**
 * Measures the areas one after another. The time left is shared among those still waiting, so a
 * slow drive cannot take it all, and what was not read is reported by name.
 */
export async function measureAll({ roots, drives, measure, totalMilliseconds, partMilliseconds, signal }) {
  const waiting = await areasOfAll(roots, drives);
  const end = Date.now() + totalMilliseconds;
  const parts = [];
  const report = [];
  for (const [index, entry] of waiting.entries()) {
    if (signal?.aborted) {
      report.push({ label: entry.label, state: 'unread' });
      continue;
    }
    note('work', 'medindo: ' + entry.label);
    const share = Math.max(0, end - Date.now()) / (waiting.length - index);
    const tree = await measure(entry.area, entry.label, Date.now() + Math.min(partMilliseconds, share));
    if (tree) parts.push({ ...entry, tree });
    report.push({ label: entry.label, state: !tree ? 'unavailable' : tree.partial ? 'partial' : 'complete' });
  }
  const cancelled = Boolean(signal?.aborted);
  if (!parts.length && !cancelled) throw new RequestError('Nenhum disco pôde ser lido.', 422);
  const count = (key) => parts.reduce((total, part) => total + part.tree[key], 0);
  return {
    parts,
    root: joined(parts),
    report,
    summary: {
      links: count('links'), skipped: count('skipped'), cancelled,
      partial: cancelled || report.some((item) => item.state !== 'complete'),
    },
  };
}
