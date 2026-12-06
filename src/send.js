import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { count, note } from './progress.js';
import { skipReasons } from './trash.js';

const batchSize = 100;

async function moveBatch(batch, { root, batchId, key, label, bin, trash }) {
  const entries = batch.filter((check) => !check.reason).map(({ file, keeper }) => ({
    id: file.id, root, path: join(root, file.relative), bytes: file.bytes, mtimeMs: file.mtimeMs, keeper,
  }));
  let answers = [];
  try {
    if (entries.length) answers = await bin.move(entries);
  } catch {
    answers = [];
  }
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const outcomes = batch.map(({ file, reason }) => {
    const answer = byId.get(file.id);
    if (!reason && answer?.ok) return { file, binPath: answer.binPath };
    return { file, reason: reason || answer?.reason || 'unknown' };
  });
  const records = outcomes.filter((outcome) => !outcome.reason).map(({ file, binPath }) => ({
    batchId, id: file.id, key, label, root, bytes: file.bytes, originalPath: join(root, file.relative), binPath,
  }));
  return { outcomes, saved: await trash.tryRecord(records) };
}

/** Splits each group into turns; every turn belongs to one folder and its rule. */
const turnsOf = (groups) => groups.flatMap(({ checked, target }) => Array.from(
  { length: Math.ceil(checked.length / batchSize) },
  (_, turn) => ({ target, batch: checked.slice(turn * batchSize, (turn + 1) * batchSize) }),
));

/**
 * Sends files already checked to the Recycle Bin, in turns, and records them as one cleanup, even
 * when they come from more than one folder. Each group is { checked, target }; each check is
 * { file, reason, keeper }, where a reason means the file stays where it is.
 */
export async function sendGroups(groups) {
  const batchId = randomUUID();
  const total = groups.reduce((sum, group) => sum + group.checked.length, 0);
  const moved = [];
  const skipped = [];
  let historySaved = true;
  note('work', 'conferindo ' + count(total) + ' antes de mover');
  for (const { batch, target } of turnsOf(groups)) {
    const { outcomes, saved } = await moveBatch(batch, { batchId, ...target });
    historySaved = historySaved && saved;
    for (const { file, reason } of outcomes) {
      const summary = { id: file.id, name: target.nameOf?.(file) ?? file.relative, bytes: file.bytes };
      if (reason) skipped.push({ ...summary, reason: skipReasons[reason] || skipReasons.failed });
      else moved.push(summary);
    }
    note('work', 'enviados à Lixeira: ' + moved.length + ' de ' + total + (skipped.length ? ' · ficaram no lugar: ' + skipped.length : ''));
  }
  return { moved, movedBytes: moved.reduce((sum, item) => sum + item.bytes, 0), skipped, historySaved };
}

export const sendChecked = (checked, target) => sendGroups([{ checked, target }]);
