import { join } from 'node:path';
import { digest } from './duplicates.js';
import { RequestError } from './errors.js';
import { sendChecked } from './send.js';

const signal = () => AbortSignal.timeout(120000);

function plan(groups, itemIds) {
  const known = new Map(groups.flatMap((group) => group.map((file) => [file.id, group])));
  const valid = Array.isArray(itemIds) && itemIds.length > 0 &&
    new Set(itemIds).size === itemIds.length && itemIds.every((id) => known.has(id));
  if (!valid) throw new RequestError('A seleção não corresponde à busca.');
  const chosen = new Set(itemIds);
  const selected = groups.filter((group) => group.some((file) => chosen.has(file.id)));
  if (selected.some((group) => group.every((file) => chosen.has(file.id)))) {
    throw new RequestError('Deixe ao menos uma cópia de cada grupo no lugar.');
  }
  return selected.map((group) => ({
    keepers: group.filter((file) => !chosen.has(file.id)),
    removals: group.filter((file) => chosen.has(file.id)),
  }));
}

const hashOf = (root, file) => digest(join(root, file.relative), file, 0, signal()).catch(() => null);

/** Reads a surviving copy again, then each file to remove, right before moving. */
async function confirmGroup(root, { keepers, removals }) {
  let twin = null;
  let held = null;
  for (const keeper of keepers) {
    twin = await hashOf(root, keeper);
    if (twin) {
      held = { path: join(root, keeper.relative), bytes: keeper.bytes, mtimeMs: keeper.mtimeMs };
      break;
    }
  }
  const checked = [];
  for (const file of removals) {
    const same = twin !== null && await hashOf(root, file) === twin;
    checked.push({ file, keeper: held, reason: same ? null : 'no-twin' });
  }
  return checked;
}

/** Sends selected duplicates to the Recycle Bin, always leaving an identical copy behind. */
export async function removeCopies({ groups, itemIds, ...target }) {
  const checked = [];
  for (const group of plan(groups, itemIds)) checked.push(...await confirmGroup(target.root, group));
  return sendChecked(checked, target);
}
